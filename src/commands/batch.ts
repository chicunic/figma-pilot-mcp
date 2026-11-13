import { z } from 'zod';
import type { FigmaResponse } from '../types/index.ts';

interface BatchError {
  index: number;
  command: string;
  error: string;
}

const batchCommandSchema = z.object({
  command: z.string().describe("Command name (e.g., 'create_frame', 'set_fill_color')"),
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

export function resolveValue(value: unknown, results: unknown[]): unknown {
  if (typeof value === 'string') {
    const match = value.match(/^\$(\d+)(\..*)?$/);
    if (match) {
      const index = parseInt(match[1]!, 10);
      if (index >= results.length) {
        throw new Error(`Reference $${index} not available (only ${results.length} results)`);
      }
      let result = results[index];

      if (match[2]) {
        const path = match[2].slice(1).split('.');
        for (const prop of path) {
          if (result && typeof result === 'object' && Object.hasOwn(result, prop)) {
            result = (result as Record<string, unknown>)[prop];
          } else {
            throw new Error(`Cannot resolve path ${match[2]} on result $${index}`);
          }
        }
      }
      return result;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((v) => resolveValue(v, results));
  }

  if (value && typeof value === 'object') {
    return resolveReferences(value as Record<string, unknown>, results);
  }

  return value;
}

export function resolveReferences(params: Record<string, unknown>, results: unknown[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, resolveValue(value, results)]));
}

export async function executeBatch(
  { commands, stopOnError }: z.output<typeof batchInput>,
  send: (command: string, params: Record<string, unknown>) => Promise<FigmaResponse>,
) {
  const results: unknown[] = [];
  const errors: BatchError[] = [];

  for (const [index, { command, params }] of commands.entries()) {
    let error: string;

    try {
      const result = await send(command, resolveReferences(params, results));
      if (result.success) {
        results.push(result.result);
        continue;
      }
      error = result.error || 'Unknown error';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    errors.push({ index, command, error });
    results.push(null);
    if (stopOnError) break;
  }

  return {
    success: errors.length === 0,
    results,
    errors: errors.length > 0 ? errors : undefined,
    executed: results.length,
    total: commands.length,
  };
}
