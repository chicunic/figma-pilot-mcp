import { z } from 'zod';
import { request, type SendCommand } from './transport.ts';

const designTypes = [
  'FRAME',
  'RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'LINE',
  'VECTOR',
  'TEXT',
  'COMPONENT',
] as const;
const treeFields = {
  type: z.enum(designTypes).describe('Node type'),
  name: z.string().optional().describe('Name'),
  x: z.number().optional().describe('X'),
  y: z.number().optional().describe('Y'),
  width: z.number().optional().describe('Width'),
  height: z.number().optional().describe('Height'),
  strokeWeight: z.number().optional().describe('Stroke weight'),
  cornerRadius: z.number().optional().describe('Corner radius'),
  opacity: z.number().optional().describe('Opacity (0-1)'),
  rotation: z.number().optional().describe('Rotation'),
  visible: z.boolean().optional().describe('Visible'),
  locked: z.boolean().optional().describe('Locked'),
  characters: z.string().optional().describe('Text content'),
  fontSize: z.number().optional().describe('Font size'),
  fontFamily: z.string().optional().describe('Font family'),
  fontStyle: z.string().optional().describe('Font style'),
  textAlignHorizontal: z.enum(['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED']).optional().describe('Text align'),
  layoutMode: z.enum(['NONE', 'HORIZONTAL', 'VERTICAL']).optional().describe('Auto layout'),
  primaryAxisAlignItems: z.enum(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN']).optional().describe('Main axis align'),
  counterAxisAlignItems: z.enum(['MIN', 'CENTER', 'MAX', 'BASELINE']).optional().describe('Cross axis align'),
  itemSpacing: z.number().optional().describe('Item spacing'),
  paddingTop: z.number().optional().describe('Padding top'),
  paddingRight: z.number().optional().describe('Padding right'),
  paddingBottom: z.number().optional().describe('Padding bottom'),
  paddingLeft: z.number().optional().describe('Padding left'),
};
const parentId = z.string().optional().describe('Parent node ID');

export const nodeTreeMcpInput = z.object({
  tree: z
    .object({
      ...treeFields,
      fills: z.array(z.any()).optional().describe('Fills'),
      strokes: z.array(z.any()).optional().describe('Strokes'),
      children: z.array(z.any()).optional().describe('Children'),
    })
    .describe('Root node'),
  parentId,
});

const rgb = z.strictObject({ r: z.number().min(0).max(1), g: z.number().min(0).max(1), b: z.number().min(0).max(1) });
const rgba = rgb.extend({ a: z.number().min(0).max(1) });
const matrix = z.tuple([z.tuple([z.number(), z.number(), z.number()]), z.tuple([z.number(), z.number(), z.number()])]);
const paint = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('SOLID'), color: rgb }),
  z.looseObject({
    type: z.enum(['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']),
    gradientTransform: matrix,
    gradientStops: z.array(z.looseObject({ position: z.number().min(0).max(1), color: rgba })).min(1),
  }),
  z.looseObject({
    type: z.literal('IMAGE'),
    scaleMode: z.enum(['FILL', 'FIT', 'CROP', 'TILE']),
    imageHash: z.string().nullable(),
  }),
  z.looseObject({
    type: z.literal('VIDEO'),
    scaleMode: z.enum(['FILL', 'FIT', 'CROP', 'TILE']),
    videoHash: z.string().nullable(),
  }),
  z.looseObject({
    type: z.literal('PATTERN'),
    sourceNodeId: z.string(),
    tileType: z.enum(['RECTANGULAR', 'HORIZONTAL_HEXAGONAL', 'VERTICAL_HEXAGONAL']),
    scalingFactor: z.number(),
    spacing: z.strictObject({ x: z.number(), y: z.number() }),
    horizontalAlignment: z.enum(['START', 'CENTER', 'END']),
  }),
  z.looseObject({ type: z.literal('SHADER'), id: z.string() }),
]);
const paints = z.array(paint).optional().describe('Figma Plugin API Paint objects');
const strictTreeFields = {
  ...treeFields,
  width: z.number().nonnegative().optional().describe('Width'),
  height: z.number().nonnegative().optional().describe('Height'),
  strokeWeight: z.number().nonnegative().optional().describe('Stroke weight'),
  cornerRadius: z.number().nonnegative().optional().describe('Corner radius'),
  opacity: z.number().min(0).max(1).optional().describe('Opacity (0-1)'),
  fontSize: z.number().positive().optional().describe('Font size'),
  fills: paints,
  strokes: paints,
};
const leafTree = z.strictObject({
  ...strictTreeFields,
  type: z.enum(['RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR', 'LINE', 'VECTOR', 'TEXT']),
  children: z.array(z.never()).max(0).optional(),
});
const containerFields = z.strictObject({ ...strictTreeFields, type: z.enum(['FRAME', 'COMPONENT']) });
type TreeNode = z.output<typeof leafTree> | (z.output<typeof containerFields> & { children?: TreeNode[] });

const strictTree: z.ZodType<TreeNode> = z.discriminatedUnion('type', [
  containerFields.extend({ children: z.array(z.lazy(() => strictTree)).optional() }),
  leafTree,
]);

export const nodeTreeInput = z.strictObject({
  tree: strictTree.describe('Root node'),
  parentId: parentId.unwrap().min(1).optional().describe('Parent node ID'),
});

const supportedTreeTypes = new Set<string>([...designTypes, 'STICKY', 'CONNECTOR', 'SHAPE_WITH_TEXT']);
const batchTreeFields = z.looseObject({
  ...strictTreeFields,
  type: z.string().refine((value) => supportedTreeTypes.has(value.toUpperCase()), 'Unsupported node type'),
});
type BatchTreeNode = z.output<typeof batchTreeFields> & { children?: BatchTreeNode[] };

const batchTree: z.ZodType<BatchTreeNode> = batchTreeFields.extend({
  children: z.array(z.lazy(() => batchTree)).optional(),
});

export const batchTreeInput = z.object({ tree: batchTree, parentId: nodeTreeInput.shape.parentId });

const createdTree = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  get children(): z.ZodOptional<z.ZodArray<typeof createdTree>> {
    return z.array(createdTree).optional();
  },
});

function treeIds({ id, children }: z.output<typeof createdTree>): {
  id: string;
  children?: ReturnType<typeof treeIds>[];
} {
  return { id, children: children?.map(treeIds) };
}

export async function createTree(send: SendCommand, input: z.output<typeof nodeTreeInput>, details: boolean) {
  const result = createdTree.parse(await request(send, 'create_node_tree', input));
  return details ? result : treeIds(result);
}
