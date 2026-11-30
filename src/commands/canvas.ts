import { z } from 'zod';
import { createError, ErrorCode } from '../utils/errors.ts';
import { commandFailure, request, type SendCommand } from './transport.ts';

export const selectionInput = z.object({});
export const getNodeInput = z.object({ nodeId: z.string().describe('Node ID') });
export const renameInput = getNodeInput.extend({ name: z.string().describe('New name') });
export const rawFindInput = z.object({
  type: z.string().optional().describe('Node type filter'),
  name: z.string().optional().describe('Name pattern (supports *)'),
  parentId: z.string().optional().describe('Search within parent'),
  limit: z.number().optional().describe('Max results'),
});
export const findInput = rawFindInput.extend({
  type: z
    .enum([
      'FRAME',
      'RECTANGLE',
      'ELLIPSE',
      'TEXT',
      'COMPONENT',
      'INSTANCE',
      'GROUP',
      'VECTOR',
      'LINE',
      'POLYGON',
      'STAR',
    ])
    .optional()
    .describe('Node type filter'),
  limit: rawFindInput.shape.limit.unwrap().default(20),
});
const radiusInput = z.number().min(0);
export const uniformCornersInput = getNodeInput.extend({ radius: radiusInput.describe('Uniform radius') });
export const individualCornersInput = getNodeInput.extend({
  topLeft: radiusInput.optional().describe('Top-left'),
  topRight: radiusInput.optional().describe('Top-right'),
  bottomLeft: radiusInput.optional().describe('Bottom-left'),
  bottomRight: radiusInput.optional().describe('Bottom-right'),
});
export const cornersInput = individualCornersInput.extend({ radius: uniformCornersInput.shape.radius.optional() });

export function resolveCorners(params: Record<string, unknown>) {
  const { nodeId, radius, topLeft, topRight, bottomLeft, bottomRight } = cornersInput.parse(params);
  const individual = [topLeft, topRight, bottomLeft, bottomRight].some((value) => value !== undefined);
  if (individual && radius !== undefined) {
    throw new Error(
      'Ambiguous parameters: radius and individual corners cannot be combined in one call. Use separate calls.',
    );
  }
  if (radius !== undefined) return { command: 'set_corner_radius', params: { nodeId, radius } };
  return { command: 'set_individual_corner_radius', params: { nodeId, topLeft, topRight, bottomLeft, bottomRight } };
}

const nodeSummary = z.object({ id: z.string(), name: z.string(), type: z.string() }).passthrough();
const selectionOutput = z.object({ count: z.number(), nodes: z.array(nodeSummary) });
const findOutput = selectionOutput.extend({ returned: z.number() });
const defaultFields = ['id', 'name', 'type'];

export function pickFields(obj: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.filter((field) => Object.hasOwn(obj, field)).map((field) => [field, obj[field]]));
}

export async function inspectSelection(send: SendCommand, fields?: string[]) {
  const { count, nodes } = selectionOutput.parse(await request(send, 'get_selection', fields ? { fields } : {}));
  return { count, nodes: nodes.map((node) => pickFields(node, fields ?? defaultFields)) };
}

export async function findNodes(send: SendCommand, input: z.output<typeof findInput>, fields?: string[]) {
  const { count, returned, nodes } = findOutput.parse(await request(send, 'find_nodes', { ...input, fields }));
  return {
    count,
    returned,
    truncated: returned < count,
    nodes: nodes.map((node) => pickFields(node, fields ?? defaultFields)),
  };
}

export async function readNode(send: SendCommand, { nodeId }: z.output<typeof getNodeInput>, fields?: string[]) {
  const data = nodeSummary.parse(await request(send, 'get_node', { nodeId, fields, includeCornerDetails: true }));
  return fields ? pickFields(data, fields) : data;
}

export const targetInput = z.union([
  z.strictObject({ selection: z.literal(true) }),
  z.strictObject({ ids: z.array(z.string().trim().min(1)).min(1) }),
]);
type Target = z.output<typeof targetInput>;

async function resolveTargets(send: SendCommand, target: Target): Promise<Array<{ id: string; name?: string }>> {
  if ('selection' in target) {
    const { nodes } = selectionOutput.parse(await request(send, 'get_selection'));
    return nodes.map(({ id, name }) => ({ id, name }));
  }
  return [...new Set(target.ids)].map((id) => ({ id }));
}

const cornerDetails = z.union([
  radiusInput,
  z.object({ topLeft: radiusInput, topRight: radiusInput, bottomLeft: radiusInput, bottomRight: radiusInput }),
]);

export async function editNodes(
  send: SendCommand,
  target: Target,
  edit: { radius: number } | { name: string },
  dryRun: boolean,
) {
  const targets = await resolveTargets(send, target);
  if (!targets.length) throw createError(ErrorCode.INVALID_PARAMS, 'The current selection is empty.');

  const isCorners = 'radius' in edit;
  const property = isCorners ? 'cornerRadius' : 'name';
  const proposed = isCorners ? edit.radius : edit.name;
  const failed = [];
  const preview = [];
  let updated = 0;
  for (const targetNode of targets) {
    const { id } = targetNode;
    let { name } = targetNode;
    try {
      if (dryRun) {
        const node = await readNode(send, { nodeId: id }, [...defaultFields, property]);
        name = node.name as string;
        const current = node[property];
        if (isCorners && !cornerDetails.safeParse(current).success) {
          throw createError(ErrorCode.INVALID_NODE_TYPE, `${node.type} nodes do not support corner radius.`);
        }
        preview.push({ id, name, current, proposed });
      } else {
        const operation = isCorners
          ? resolveCorners({ nodeId: id, radius: edit.radius })
          : { command: 'set_name', params: renameInput.parse({ nodeId: id, name: edit.name }) };
        await request(send, operation.command, operation.params);
        updated++;
      }
    } catch (error) {
      const failure = commandFailure(error);
      failed.push(dryRun ? { id, name, current: null, proposed, ...failure } : { id, ...failure });
    }
  }
  return dryRun ? { preview, failed } : { updated, failed };
}
