import { z } from 'zod';
import { MAX_NODE_LINKS, NODE_LINK_KINDS } from '../types/links.ts';
import { getNodeInput } from './canvas.ts';
import { request, type SendCommand } from './transport.ts';

const linkKind = z.enum(NODE_LINK_KINDS);
export const linksInput = getNodeInput.extend({
  nodeId: getNodeInput.shape.nodeId.trim().min(1),
  kind: linkKind.optional().describe('Limit the result to one kind of link'),
  limit: z.number().int().min(1).max(MAX_NODE_LINKS).default(MAX_NODE_LINKS),
});

const linksOutput = z.object({
  nodeId: z.string(),
  links: z.array(z.object({ kind: linkKind, id: z.string(), key: z.string().optional() })).max(MAX_NODE_LINKS),
  truncated: z.boolean(),
  unresolved: z.array(linkKind),
});

export async function listNodeLinks(send: SendCommand, input: z.output<typeof linksInput>) {
  return linksOutput.parse(await request(send, 'get_node_links', input));
}
