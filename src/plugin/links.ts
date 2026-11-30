import { MAX_NODE_LINKS, NODE_LINK_KINDS, type NodeLink, type NodeLinkKind } from '../types/links.ts';

function* variableIds(value: unknown): Generator<string> {
  if (!value || typeof value !== 'object') return;
  if ('type' in value && value.type === 'VARIABLE_ALIAS' && 'id' in value && typeof value.id === 'string') {
    yield value.id;
    return;
  }
  for (const field of Object.values(value)) yield* variableIds(field);
}

function* prototypeIds(actions: readonly Action[]): Generator<string> {
  for (const action of actions) {
    if ('destinationId' in action && action.destinationId) yield action.destinationId;
    if (action.type === 'CONDITIONAL') {
      for (const block of action.conditionalBlocks) yield* prototypeIds(block.actions);
    }
  }
}

function* styleIds(node: BaseNode, unresolved: Set<NodeLinkKind>): Generator<string> {
  const ids = [
    'fillStyleId' in node ? node.fillStyleId : undefined,
    'strokeStyleId' in node ? node.strokeStyleId : undefined,
    'effectStyleId' in node ? node.effectStyleId : undefined,
    'gridStyleId' in node ? node.gridStyleId : undefined,
    'textStyleId' in node ? node.textStyleId : undefined,
  ];
  for (const id of ids) if (typeof id === 'string' && id) yield id;
  if (!ids.includes(figma.mixed)) return;

  if (node.type === 'TEXT') {
    try {
      for (const segment of node.getStyledTextSegments(['fillStyleId', 'textStyleId'])) {
        if (segment.fillStyleId) yield segment.fillStyleId;
        if (segment.textStyleId) yield segment.textStyleId;
      }
      return;
    } catch {
      unresolved.add('style');
    }
  } else {
    unresolved.add('style');
  }
}

async function* nodeLinks(node: BaseNode, kind: NodeLinkKind | undefined, unresolved: Set<NodeLinkKind>) {
  if ((!kind || kind === 'component') && node.type === 'INSTANCE') {
    const component = await node.getMainComponentAsync().catch(() => null);
    if (component) yield { kind: 'component', id: component.id, key: component.key } satisfies NodeLink;
    else unresolved.add('component');
  }
  if (!kind || kind === 'style') {
    for (const id of styleIds(node, unresolved)) yield { kind: 'style', id } satisfies NodeLink;
  }
  if ((!kind || kind === 'variable') && 'boundVariables' in node) {
    for (const id of variableIds(node.boundVariables)) yield { kind: 'variable', id } satisfies NodeLink;
  }
  if ((!kind || kind === 'prototype') && 'reactions' in node) {
    for (const { actions, action } of node.reactions) {
      for (const id of prototypeIds(actions ?? (action ? [action] : []))) {
        yield { kind: 'prototype', id } satisfies NodeLink;
      }
    }
  }
}

export async function readNodeLinks(params: Record<string, unknown>) {
  const limit = params.limit ?? MAX_NODE_LINKS;
  const kind = params.kind as NodeLinkKind | undefined;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_NODE_LINKS) {
    throw new Error(`Link limit must be an integer from 1 to ${MAX_NODE_LINKS}.`);
  }
  if (kind !== undefined && !NODE_LINK_KINDS.includes(kind)) throw new Error('Unsupported link kind.');

  const node = await figma.getNodeByIdAsync(params.nodeId as string);
  if (!node) throw new Error('Node not found');

  const links = new Map<string, NodeLink>();
  const unresolved = new Set<NodeLinkKind>();
  let truncated = false;
  for await (const link of nodeLinks(node, kind, unresolved)) {
    const key = `${link.kind}:${link.id}`;
    if (links.has(key)) continue;
    if (links.size === limit) {
      truncated = true;
      break;
    }
    links.set(key, link);
  }

  return { nodeId: node.id, links: [...links.values()], truncated, unresolved: [...unresolved] };
}
