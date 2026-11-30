export const NODE_LINK_KINDS = ['component', 'style', 'variable', 'prototype'] as const;
export const MAX_NODE_LINKS = 50;

export type NodeLinkKind = (typeof NODE_LINK_KINDS)[number];

export interface NodeLink {
  kind: NodeLinkKind;
  id: string;
  key?: string;
}
