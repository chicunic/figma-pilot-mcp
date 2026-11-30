import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { MAX_CHILDREN_PAGE_SIZE } from '../types/children.ts';
import { createError, ErrorCode } from '../utils/errors.ts';
import { getNodeInput } from './canvas.ts';
import { request, type SendCommand } from './transport.ts';

const positionInput = z.object({
  offset: z.number().int().positive().describe('Number of layers already returned'),
  lastId: z.string().min(1).describe('ID of the last layer returned'),
  total: z.number().int().positive().describe('Number of direct children at the last read'),
});

export const childrenPageInput = getNodeInput.extend({
  nodeId: getNodeInput.shape.nodeId.trim().min(1).describe('Parent node ID'),
  limit: z.number().int().min(1).max(MAX_CHILDREN_PAGE_SIZE).default(MAX_CHILDREN_PAGE_SIZE),
  after: positionInput.optional().describe('The next position returned by a previous page'),
});

const cursorInput = positionInput.extend({
  version: z.literal(1),
  channel: z.string().min(1),
  parentId: z.string().min(1),
});

const childrenPageOutput = z.object({
  parentId: z.string(),
  nodes: z
    .array(z.object({ id: z.string(), name: z.string(), type: z.string(), childCount: z.number().int().nonnegative() }))
    .max(MAX_CHILDREN_PAGE_SIZE),
  next: positionInput.nullable(),
});

function decodeCursor(value: unknown): z.output<typeof cursorInput> {
  try {
    const token = z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .parse(value);
    return cursorInput.parse(JSON.parse(Buffer.from(token, 'base64url').toString('utf8')));
  } catch {
    throw createError(
      ErrorCode.INVALID_PARAMS,
      'Invalid --cursor. Use the nextCursor from a previous children result.',
    );
  }
}

export function prepareChildrenPage(
  { nodeId, limit, cursor }: { nodeId: unknown; limit: number | undefined; cursor: unknown },
  channel: string,
): z.output<typeof childrenPageInput> {
  const input = childrenPageInput.parse({ nodeId, limit });
  if (cursor === undefined) return input;

  const { version: _, channel: cursorChannel, parentId, ...after } = decodeCursor(cursor);
  if (parentId !== input.nodeId || cursorChannel !== channel) {
    throw createError(ErrorCode.INVALID_PARAMS, 'The cursor belongs to a different parent node or channel.');
  }
  return { ...input, after };
}

export async function listChildrenPage(send: SendCommand, input: z.output<typeof childrenPageInput>, channel: string) {
  const { parentId, nodes, next } = childrenPageOutput.parse(await request(send, 'get_children_page', input));
  const nextCursor = next
    ? Buffer.from(JSON.stringify({ version: 1, channel, parentId, ...next })).toString('base64url')
    : null;
  return { parentId, nodes, nextCursor };
}
