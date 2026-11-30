import { z } from 'zod';
import { autoLayoutInput, createFrameInput, createTextInput } from './basic.ts';
import {
  getNodeInput,
  individualCornersInput,
  rawFindInput,
  renameInput,
  selectionInput,
  uniformCornersInput,
} from './canvas.ts';
import { isPluginCommand, type PluginCommand, pluginCommands } from './catalog.ts';
import { childrenPageInput } from './children.ts';
import { linksInput } from './links.ts';
import { commandFailure, request, type SendCommand } from './transport.ts';
import { batchTreeInput } from './tree.ts';

interface BatchError {
  index: number;
  command: string;
  error: string;
  code: string;
  observed?: unknown;
  readbackError?: unknown;
}

const batchCommandSchema = z.object({
  command: z.string().describe("Plugin command name (e.g., 'create_frame', 'set_corner_radius')"),
  params: z
    .record(z.string(), z.unknown())
    .describe(
      'Command parameters. References must occupy the entire value: $0.id or $0.children.0.id; no interpolation or bracket syntax',
    ),
});

export const batchInput = z.object({
  commands: z.array(batchCommandSchema).min(1).max(20).describe('Commands to execute in order'),
  stopOnError: z.boolean().default(true).describe('Stop execution on first error'),
});

const fields = z.array(z.string()).optional();
const parameterSchemas: Partial<Record<PluginCommand, z.ZodType>> = {
  get_selection: selectionInput.extend({ fields }),
  get_node: getNodeInput.extend({ fields, includeCornerDetails: z.boolean().optional() }),
  get_node_links: linksInput,
  get_children_page: childrenPageInput,
  find_nodes: rawFindInput.extend({ fields, limit: rawFindInput.shape.limit.unwrap().int().positive().optional() }),
  set_corner_radius: uniformCornersInput,
  set_individual_corner_radius: individualCornersInput,
  set_name: renameInput,
  create_node_tree: batchTreeInput,
  create_frame: createFrameInput.extend({
    width: createFrameInput.shape.width.unwrap().nonnegative().default(100),
    height: createFrameInput.shape.height.unwrap().nonnegative().default(100),
  }),
  create_text: createTextInput,
  set_auto_layout: autoLayoutInput,
};

export function batchJsonSchema(command?: string) {
  if (command === undefined) {
    return z.toJSONSchema(batchInput, {
      io: 'input',
      override: ({ zodSchema, jsonSchema }) => {
        if (zodSchema === batchCommandSchema.shape.command) jsonSchema.enum = [...pluginCommands];
      },
    });
  }
  if (!isPluginCommand(command)) throw new Error(`Unknown command: ${command}`);
  const schema = parameterSchemas[command];
  if (!schema) throw new Error(`Parameter schema is unavailable for ${command}.`);
  return z.toJSONSchema(schema, { io: 'input' });
}

function reference(value: unknown) {
  return typeof value === 'string' ? value.match(/^\$(\d+)(\..*)?$/) : null;
}

export function resolveValue(value: unknown, results: unknown[]): unknown {
  const match = reference(value);
  if (match) {
    const index = Number(match[1]);
    if (index >= results.length) {
      throw new Error(`Reference $${index} not available (only ${results.length} results)`);
    }
    let result = results[index];
    if (match[2]) {
      for (const prop of match[2].slice(1).split('.')) {
        if (result && typeof result === 'object' && Object.hasOwn(result, prop)) {
          result = (result as Record<string, unknown>)[prop];
        } else {
          throw new Error(`Cannot resolve path ${match[2]} on result $${index}`);
        }
      }
    }
    return result;
  }
  if (Array.isArray(value)) return value.map((item) => resolveValue(item, results));
  if (value && typeof value === 'object') return resolveReferences(value as Record<string, unknown>, results);
  return value;
}

export function resolveReferences(params: Record<string, unknown>, results: unknown[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, resolveValue(value, results)]));
}

function validateReferences(value: unknown, step: number): void {
  const match = reference(value);
  if (match && Number(match[1]) >= step) {
    throw new Error(`Reference $${match[1]} must point to an earlier step.`);
  }
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) validateReferences(entry, step);
  }
}

function getAtPath(value: unknown, path: PropertyKey[]): unknown {
  for (const key of path) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

function parameterError(command: PluginCommand, params: Record<string, unknown>, deferReferences: boolean) {
  const parsed = parameterSchemas[command]?.safeParse(params);
  if (!parsed || parsed.success) return undefined;
  const issues = parsed.error.issues.filter((issue) => !deferReferences || !reference(getAtPath(params, issue.path)));
  return issues.length > 0 ? z.prettifyError({ issues }) : undefined;
}

type BatchInput = z.output<typeof batchInput>;

export function prepareBatch(input: BatchInput) {
  const errors: BatchError[] = [];
  for (const [index, { command, params }] of input.commands.entries()) {
    if (!isPluginCommand(command)) {
      errors.push({ index, command, code: 'UNKNOWN_COMMAND', error: `Unknown command: ${command}` });
      continue;
    }
    try {
      validateReferences(params, index);
    } catch (error) {
      errors.push({ index, command, code: 'INVALID_REFERENCE', error: commandFailure(error).message });
      continue;
    }
    const error = parameterError(command, params, true);
    if (error) errors.push({ index, command, code: 'INVALID_PARAMS', error });
  }
  return { ...input, errors };
}

function batchResult(total: number, results: unknown[], errors: BatchError[]) {
  return {
    success: errors.length === 0,
    results,
    errors: errors.length > 0 ? errors : undefined,
    executed: results.length,
    total,
  };
}

async function executeStep(command: string, params: Record<string, unknown>, send: SendCommand, results: unknown[]) {
  let resolved: Record<string, unknown>;
  try {
    resolved = resolveReferences(params, results);
  } catch (error) {
    return { error: { code: 'INVALID_REFERENCE', error: commandFailure(error).message } };
  }
  if (isPluginCommand(command)) {
    const error = parameterError(command, resolved, false);
    if (error) return { error: { code: 'INVALID_PARAMS', error } };
  }
  try {
    return { result: await request(send, command, resolved) };
  } catch (error) {
    const { message, ...failure } = commandFailure(error);
    return { error: { ...failure, error: message } };
  }
}

export async function executeBatch(
  { commands, stopOnError, errors: preflightErrors }: ReturnType<typeof prepareBatch>,
  send: SendCommand,
) {
  if (preflightErrors.length) return batchResult(commands.length, [], preflightErrors);

  const results: unknown[] = [];
  const errors: BatchError[] = [];
  for (const [index, { command, params }] of commands.entries()) {
    const { result, error } = await executeStep(command, params, send, results);
    results.push(error ? null : result);
    if (error) {
      errors.push({ index, command, ...error });
      if (stopOnError) break;
    }
  }
  return batchResult(commands.length, results, errors);
}
