// Type Definitions
export interface CommandMessage {
  id: string;
  command: string;
  params: Record<string, unknown>;
}

export interface NodeInfo {
  id: string;
  name: string;
  type: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  rotation?: number;
  children?: NodeInfo[];
}

// Event Subscription State
export const eventSubscriptions: {
  selectionchange: boolean;
  currentpagechange: boolean;
  documentchange: boolean;
  stylechange: boolean;
} = {
  selectionchange: false,
  currentpagechange: false,
  documentchange: false,
  stylechange: false,
};

// Constants
export function sanitizeChannelName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w-]/g, '-') // Replace non-word chars (except -) with -
    .replace(/-+/g, '-') // Collapse multiple dashes
    .replace(/^-|-$/g, ''); // Trim leading/trailing dashes
}

export const FILE_CHANNEL = `figma-pilot-${figma.fileKey || sanitizeChannelName(figma.root.name) || 'local'}`;

// Helper Functions
export async function appendToParent(node: SceneNode, parentId?: string): Promise<void> {
  if (parentId) {
    const parent = await figma.getNodeByIdAsync(parentId);
    if (parent && 'appendChild' in parent) {
      (parent as ChildrenMixin).appendChild(node);
    }
  }
}

export async function getNode(nodeId: string, requiredProp: string): Promise<BaseNode> {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || !(requiredProp in node)) {
    throw new Error(`Node not found or missing property: ${requiredProp}`);
  }
  return node;
}

export async function getSceneNode(nodeId: string): Promise<SceneNode> {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.type === 'DOCUMENT' || node.type === 'PAGE') {
    throw new Error('Node not found or not a scene node');
  }
  return node;
}

export async function getSceneNodes(nodeIds: string[]): Promise<SceneNode[]> {
  const nodes: SceneNode[] = [];
  for (const id of nodeIds) {
    nodes.push(await getSceneNode(id));
  }
  return nodes;
}

export async function getTextNode(nodeId: string): Promise<TextNode> {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (node?.type !== 'TEXT') throw new Error('Node not found or not a text node');
  return node;
}

export async function loadTextFont(node: TextNode): Promise<void> {
  const fontName = node.fontName;
  if (fontName === figma.mixed) throw new Error('Mixed fonts not supported');
  await figma.loadFontAsync(fontName);
}

export function getNodesParent(nodes: SceneNode[]): ChildrenMixin & BaseNode {
  if (nodes.length === 0) throw new Error('No nodes provided');
  const parent = nodes[0]!.parent;
  if (!parent || !('children' in parent)) throw new Error('Cannot operate on nodes without valid parent');
  return parent;
}

export function createImagePaint(imageHash: string, params: Record<string, unknown>): ImagePaint {
  return {
    type: 'IMAGE',
    imageHash,
    scaleMode: (params.scaleMode as ImagePaint['scaleMode']) || 'FILL',
    ...(params.filters ? { filters: params.filters as ImageFilters } : {}),
  };
}

type BooleanOperation = (nodes: SceneNode[], parent: ChildrenMixin & BaseNode) => BooleanOperationNode;

export async function performBooleanOperation(
  nodeIds: string[],
  operation: BooleanOperation,
  minNodes = 2,
): Promise<{ id: string; name: string }> {
  const nodes = await getSceneNodes(nodeIds);
  if (nodes.length < minNodes) throw new Error(`Need at least ${minNodes} nodes for boolean operation`);
  const result = operation(nodes, getNodesParent(nodes));
  return { id: result.id, name: result.name };
}

type LocalStyleType = 'PAINT' | 'TEXT' | 'EFFECT' | 'GRID';
export type AnyLocalStyle = PaintStyle | TextStyle | EffectStyle | GridStyle;

export async function moveStyleAfter<T extends AnyLocalStyle>(
  targetStyleId: string,
  referenceStyleId: string | undefined,
  styleType: LocalStyleType,
  moveFn: (target: T, reference: T | null) => void,
): Promise<{ moved: boolean; targetId: string }> {
  const target = await figma.getStyleByIdAsync(targetStyleId);
  if (!target || target.type !== styleType) throw new Error(`Target ${styleType.toLowerCase()} style not found`);

  let reference: T | null = null;
  if (referenceStyleId) {
    const ref = await figma.getStyleByIdAsync(referenceStyleId);
    if (!ref || ref.type !== styleType) throw new Error(`Reference ${styleType.toLowerCase()} style not found`);
    reference = ref as T;
  }

  moveFn(target as T, reference);
  return { moved: true, targetId: target.id };
}

export function getTopFrame(node: BaseNode): FrameNode | ComponentNode | null {
  let current: BaseNode | null = node;
  let topFrame: FrameNode | ComponentNode | null = null;

  while (current && current.type !== 'PAGE') {
    if (current.type === 'FRAME' || current.type === 'COMPONENT') {
      topFrame = current;
    }
    current = current.parent;
  }

  return topFrame;
}

export function serializeNode(node: BaseNode, includeDetails = false): NodeInfo {
  const info: NodeInfo = {
    id: node.id,
    name: node.name,
    type: node.type,
  };

  if ('x' in node) info.x = node.x;
  if ('y' in node) info.y = node.y;
  if ('width' in node) info.width = node.width;
  if ('height' in node) info.height = node.height;

  if (includeDetails) {
    if ('visible' in node) info.visible = node.visible;
    if ('locked' in node) info.locked = node.locked;
    if ('opacity' in node) info.opacity = node.opacity;
    if ('rotation' in node) info.rotation = node.rotation;
  }

  return info;
}

export function matchName(nodeName: string, pattern: string): boolean {
  if (pattern.includes('*')) {
    const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`^${escaped.join('.*')}$`);
    return regex.test(nodeName);
  }
  return nodeName === pattern;
}

// Node tree definition for create_node_tree
export interface NodeTreeDef {
  type: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: number;
  cornerRadius?: number;
  opacity?: number;
  rotation?: number;
  visible?: boolean;
  locked?: boolean;
  characters?: string;
  fontSize?: number;
  fontFamily?: string;
  fontStyle?: string;
  textAlignHorizontal?: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';
  layoutMode?: 'NONE' | 'HORIZONTAL' | 'VERTICAL';
  primaryAxisAlignItems?: 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN';
  counterAxisAlignItems?: 'MIN' | 'CENTER' | 'MAX' | 'BASELINE';
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  children?: NodeTreeDef[];
}

export interface CreatedNodeInfo {
  id: string;
  name: string;
  type: string;
  children?: CreatedNodeInfo[];
}

export async function createNodeFromDef(def: NodeTreeDef, parent?: ChildrenMixin): Promise<SceneNode> {
  let node: SceneNode;
  switch (def.type.toUpperCase()) {
    case 'FRAME':
      node = figma.createFrame();
      break;
    case 'RECTANGLE':
      node = figma.createRectangle();
      break;
    case 'ELLIPSE':
      node = figma.createEllipse();
      break;
    case 'POLYGON':
      node = figma.createPolygon();
      break;
    case 'STAR':
      node = figma.createStar();
      break;
    case 'LINE':
      node = figma.createLine();
      break;
    case 'VECTOR':
      node = figma.createVector();
      break;
    case 'TEXT':
      node = figma.createText();
      break;
    case 'COMPONENT':
      node = figma.createComponent();
      break;
    case 'STICKY':
      node = figma.createSticky();
      break;
    case 'CONNECTOR':
      node = figma.createConnector();
      break;
    case 'SHAPE_WITH_TEXT':
      node = figma.createShapeWithText();
      break;
    default:
      throw new Error(`Unsupported node type: ${def.type}`);
  }

  // Set basic properties
  if (def.name) node.name = def.name;
  if (def.x !== undefined) node.x = def.x;
  if (def.y !== undefined) node.y = def.y;
  if (def.width !== undefined && def.height !== undefined && 'resize' in node) {
    node.resize(def.width, def.height);
  }
  if (def.visible !== undefined) node.visible = def.visible;
  if (def.locked !== undefined) node.locked = def.locked;

  // Geometry properties
  if ('fills' in node && def.fills) {
    node.fills = def.fills;
  }
  if ('strokes' in node && def.strokes) {
    node.strokes = def.strokes;
  }
  if ('strokeWeight' in node && def.strokeWeight !== undefined) {
    node.strokeWeight = def.strokeWeight;
  }
  if ('cornerRadius' in node && def.cornerRadius !== undefined) {
    (node as CornerMixin).cornerRadius = def.cornerRadius;
  }
  if ('opacity' in node && def.opacity !== undefined) {
    node.opacity = def.opacity;
  }
  if ('rotation' in node && def.rotation !== undefined) {
    node.rotation = def.rotation;
  }

  // Text properties
  if (node.type === 'TEXT') {
    const fontFamily = def.fontFamily || 'Inter';
    const fontStyle = def.fontStyle || 'Regular';
    await figma.loadFontAsync({ family: fontFamily, style: fontStyle });
    node.fontName = { family: fontFamily, style: fontStyle };

    if (def.characters) node.characters = def.characters;
    if (def.fontSize) node.fontSize = def.fontSize;
    if (def.textAlignHorizontal) node.textAlignHorizontal = def.textAlignHorizontal;
  }

  // Auto layout properties
  if (node.type === 'FRAME' || node.type === 'COMPONENT') {
    const frameNode = node;
    if (def.layoutMode) frameNode.layoutMode = def.layoutMode;
    if (def.primaryAxisAlignItems) frameNode.primaryAxisAlignItems = def.primaryAxisAlignItems;
    if (def.counterAxisAlignItems) frameNode.counterAxisAlignItems = def.counterAxisAlignItems;
    if (def.itemSpacing !== undefined) frameNode.itemSpacing = def.itemSpacing;
    if (def.paddingTop !== undefined) frameNode.paddingTop = def.paddingTop;
    if (def.paddingRight !== undefined) frameNode.paddingRight = def.paddingRight;
    if (def.paddingBottom !== undefined) frameNode.paddingBottom = def.paddingBottom;
    if (def.paddingLeft !== undefined) frameNode.paddingLeft = def.paddingLeft;
  }
  if (parent) {
    parent.appendChild(node);
  }
  if (def.children && 'appendChild' in node) {
    for (const childDef of def.children) {
      await createNodeFromDef(childDef, node);
    }
  }

  return node;
}

export function serializeCreatedTree(node: SceneNode): CreatedNodeInfo {
  const info: CreatedNodeInfo = {
    id: node.id,
    name: node.name,
    type: node.type,
  };

  if ('children' in node && node.children.length > 0) {
    info.children = node.children.map(serializeCreatedTree);
  }

  return info;
}

// Command Handler Type
export type CommandHandler = (params: Record<string, unknown>) => Promise<unknown>;
