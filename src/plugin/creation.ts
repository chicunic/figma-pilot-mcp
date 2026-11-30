import type { PluginCommand } from '../commands/catalog.ts';
import type { CommandHandler, NodeTreeDef } from './shared.ts';
import { appendToParent, createImagePaint, createNodeFromDef, getSceneNode, serializeCreatedTree } from './shared.ts';

export const creationHandlers = {
  // Create Commands
  create_frame: async (p) => {
    const frame = figma.createFrame();
    frame.name = (p.name as string) || 'Frame';
    frame.x = (p.x as number) || 0;
    frame.y = (p.y as number) || 0;
    frame.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(frame, p.parentId as string);
    return { id: frame.id, name: frame.name };
  },

  create_rectangle: async (p) => {
    const rect = figma.createRectangle();
    rect.name = (p.name as string) || 'Rectangle';
    rect.x = (p.x as number) || 0;
    rect.y = (p.y as number) || 0;
    rect.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(rect, p.parentId as string);
    return { id: rect.id, name: rect.name };
  },

  create_ellipse: async (p) => {
    const ellipse = figma.createEllipse();
    ellipse.name = (p.name as string) || 'Ellipse';
    ellipse.x = (p.x as number) || 0;
    ellipse.y = (p.y as number) || 0;
    ellipse.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(ellipse, p.parentId as string);
    return { id: ellipse.id, name: ellipse.name };
  },

  create_polygon: async (p) => {
    const polygon = figma.createPolygon();
    polygon.name = (p.name as string) || 'Polygon';
    polygon.x = (p.x as number) || 0;
    polygon.y = (p.y as number) || 0;
    polygon.pointCount = (p.pointCount as number) || 3;
    polygon.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(polygon, p.parentId as string);
    return { id: polygon.id, name: polygon.name };
  },

  create_star: async (p) => {
    const star = figma.createStar();
    star.name = (p.name as string) || 'Star';
    star.x = (p.x as number) || 0;
    star.y = (p.y as number) || 0;
    star.pointCount = (p.pointCount as number) || 5;
    star.innerRadius = (p.innerRadius as number) || 0.4;
    star.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(star, p.parentId as string);
    return { id: star.id, name: star.name };
  },

  create_line: async (p) => {
    const line = figma.createLine();
    line.name = (p.name as string) || 'Line';
    line.x = (p.x as number) || 0;
    line.y = (p.y as number) || 0;
    line.resize((p.length as number) || 100, 0);
    if (p.rotation) line.rotation = p.rotation as number;
    await appendToParent(line, p.parentId as string);
    return { id: line.id, name: line.name };
  },

  create_vector: async (p) => {
    const vector = figma.createVector();
    vector.name = (p.name as string) || 'Vector';
    vector.x = (p.x as number) || 0;
    vector.y = (p.y as number) || 0;
    if (p.vectorPaths) vector.vectorPaths = p.vectorPaths as VectorPaths;
    await appendToParent(vector, p.parentId as string);
    return { id: vector.id, name: vector.name };
  },

  create_text: async (p) => {
    const text = figma.createText();
    const fontFamily = (p.fontFamily as string) || 'Inter';
    const fontStyle = (p.fontStyle as string) || 'Regular';
    await figma.loadFontAsync({ family: fontFamily, style: fontStyle });
    text.fontName = { family: fontFamily, style: fontStyle };
    text.characters = (p.characters as string) || '';
    text.x = (p.x as number) || 0;
    text.y = (p.y as number) || 0;
    if (p.fontSize) text.fontSize = p.fontSize as number;
    await appendToParent(text, p.parentId as string);
    return { id: text.id, characters: text.characters };
  },

  create_component: async (p) => {
    const component = figma.createComponent();
    component.name = (p.name as string) || 'Component';
    component.x = (p.x as number) || 0;
    component.y = (p.y as number) || 0;
    component.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(component, p.parentId as string);
    return { id: component.id, name: component.name, key: component.key };
  },

  create_component_from_node: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    const component = figma.createComponentFromNode(node);
    return { id: component.id, name: component.name, key: component.key };
  },

  create_component_instance: async (p) => {
    const component = await figma.importComponentByKeyAsync(p.componentKey as string);
    const instance = component.createInstance();
    instance.x = (p.x as number) || 0;
    instance.y = (p.y as number) || 0;
    await appendToParent(instance, p.parentId as string);
    return { id: instance.id, name: instance.name };
  },

  create_page: async (p) => {
    const page = figma.createPage();
    page.name = (p.name as string) || 'New Page';
    return { id: page.id, name: page.name };
  },

  create_section: async (p) => {
    const section = figma.createSection();
    section.name = (p.name as string) || 'Section';
    section.x = (p.x as number) || 0;
    section.y = (p.y as number) || 0;
    section.resizeWithoutConstraints((p.width as number) || 400, (p.height as number) || 400);
    return { id: section.id, name: section.name };
  },

  create_slice: async (p) => {
    const slice = figma.createSlice();
    slice.name = (p.name as string) || 'Slice';
    slice.x = (p.x as number) || 0;
    slice.y = (p.y as number) || 0;
    slice.resize((p.width as number) || 100, (p.height as number) || 100);
    await appendToParent(slice, p.parentId as string);
    return { id: slice.id, name: slice.name };
  },

  create_from_svg: async (p) => {
    const node = figma.createNodeFromSvg(p.svg as string);
    node.name = (p.name as string) || 'SVG';
    node.x = (p.x as number) || 0;
    node.y = (p.y as number) || 0;
    await appendToParent(node, p.parentId as string);
    return { id: node.id, name: node.name };
  },

  create_image: async (p) => {
    const imageData = figma.base64Decode(p.base64 as string);
    const image = figma.createImage(imageData);
    const rect = figma.createRectangle();
    rect.name = (p.name as string) || 'Image';
    rect.x = (p.x as number) || 0;
    rect.y = (p.y as number) || 0;
    rect.resize((p.width as number) || 100, (p.height as number) || 100);
    rect.fills = [createImagePaint(image.hash, p)];
    await appendToParent(rect, p.parentId as string);
    return { id: rect.id, name: rect.name, imageHash: image.hash };
  },

  // Table Commands
  create_table: async (p) => {
    const table = figma.createTable(p.numRows as number, p.numColumns as number);
    table.name = (p.name as string) || 'Table';
    if (p.x !== undefined) table.x = p.x as number;
    if (p.y !== undefined) table.y = p.y as number;
    await appendToParent(table, p.parentId as string);
    return { id: table.id, name: table.name, numRows: p.numRows, numColumns: p.numColumns };
  },

  // FigJam Commands
  create_sticky: async (p) => {
    const sticky = figma.createSticky();
    if (p.text) {
      await figma.loadFontAsync(sticky.text.fontName as FontName);
      sticky.text.characters = p.text as string;
    }
    if (p.x !== undefined) sticky.x = p.x as number;
    if (p.y !== undefined) sticky.y = p.y as number;
    if (p.color) {
      const c = p.color as { r: number; g: number; b: number };
      sticky.fills = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b } }];
    }
    if (p.authorVisible !== undefined) sticky.authorVisible = p.authorVisible as boolean;
    await appendToParent(sticky, p.parentId as string);
    return { id: sticky.id, name: sticky.name };
  },

  create_connector: async (p) => {
    const connector = figma.createConnector();
    if (p.name) connector.name = p.name as string;
    if (p.startNodeId) {
      const startNode = await getSceneNode(p.startNodeId as string);
      connector.connectorStart = {
        endpointNodeId: startNode.id,
        magnet: (p.startMagnet as ConnectorEndpointEndpointNodeIdAndMagnet['magnet']) || 'AUTO',
      };
    }
    if (p.endNodeId) {
      const endNode = await getSceneNode(p.endNodeId as string);
      connector.connectorEnd = {
        endpointNodeId: endNode.id,
        magnet: (p.endMagnet as ConnectorEndpointEndpointNodeIdAndMagnet['magnet']) || 'AUTO',
      };
    }
    if (p.strokeColor) {
      const c = p.strokeColor as { r: number; g: number; b: number };
      connector.strokes = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b } }];
    }
    if (p.strokeWeight !== undefined) connector.strokeWeight = p.strokeWeight as number;
    if (p.connectorLineType) connector.connectorLineType = p.connectorLineType as 'STRAIGHT' | 'ELBOWED';
    if (p.connectorStartStrokeCap) connector.connectorStartStrokeCap = p.connectorStartStrokeCap as ConnectorStrokeCap;
    if (p.connectorEndStrokeCap) connector.connectorEndStrokeCap = p.connectorEndStrokeCap as ConnectorStrokeCap;
    return { id: connector.id, name: connector.name };
  },

  create_shape_with_text: async (p) => {
    const shapeType =
      (p.shapeType as
        | 'SQUARE'
        | 'ELLIPSE'
        | 'ROUNDED_RECTANGLE'
        | 'DIAMOND'
        | 'TRIANGLE_UP'
        | 'TRIANGLE_DOWN'
        | 'PARALLELOGRAM_RIGHT'
        | 'PARALLELOGRAM_LEFT'
        | 'ENG_DATABASE'
        | 'ENG_QUEUE'
        | 'ENG_FILE'
        | 'ENG_FOLDER') || 'ROUNDED_RECTANGLE';
    const shapeWithText = figma.createShapeWithText();
    shapeWithText.shapeType = shapeType;
    if (p.text) {
      await figma.loadFontAsync(shapeWithText.text.fontName as FontName);
      shapeWithText.text.characters = p.text as string;
    }
    if (p.name) shapeWithText.name = p.name as string;
    if (p.x !== undefined) shapeWithText.x = p.x as number;
    if (p.y !== undefined) shapeWithText.y = p.y as number;
    if (p.width !== undefined && p.height !== undefined) {
      shapeWithText.resize(p.width as number, p.height as number);
    }
    if (p.color) {
      const c = p.color as { r: number; g: number; b: number };
      shapeWithText.fills = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b } }];
    }
    await appendToParent(shapeWithText, p.parentId as string);
    return { id: shapeWithText.id, name: shapeWithText.name };
  },

  // Image Commands
  get_image_by_hash: async (p) => {
    const image = figma.getImageByHash(p.hash as string);
    if (!image) throw new Error('Image not found');
    const size = await image.getSizeAsync();
    return { hash: image.hash, width: size.width, height: size.height };
  },

  get_image_bytes: async (p) => {
    const image = figma.getImageByHash(p.hash as string);
    if (!image) throw new Error('Image not found');
    const bytes = await image.getBytesAsync();
    const base64 = figma.base64Encode(bytes);
    return { hash: image.hash, base64, size: bytes.length };
  },

  create_image_from_url: async (p) => {
    const image = await figma.createImageAsync(p.url as string);
    const size = await image.getSizeAsync();
    const rect = figma.createRectangle();
    rect.name = (p.name as string) || 'Image';
    rect.x = (p.x as number) || 0;
    rect.y = (p.y as number) || 0;
    rect.resize((p.width as number) || size.width, (p.height as number) || size.height);
    rect.fills = [createImagePaint(image.hash, p)];
    await appendToParent(rect, p.parentId as string);
    return { id: rect.id, name: rect.name, imageHash: image.hash, width: size.width, height: size.height };
  },

  // Node Tree Command
  create_node_tree: async (p) => {
    const tree = p.tree as NodeTreeDef;
    if (!tree?.type) throw new Error('Invalid tree definition');

    let parent: ChildrenMixin | undefined;
    if (p.parentId) {
      const node = await figma.getNodeByIdAsync(p.parentId as string);
      if (!node || !('appendChild' in node) || node.type === 'DOCUMENT') {
        throw new Error('Parent not found or cannot contain scene nodes');
      }
      parent = node;
    }
    const rootNode = await createNodeFromDef(tree);
    parent?.appendChild(rootNode);
    return serializeCreatedTree(rootNode);
  },
} satisfies Partial<Record<PluginCommand, CommandHandler>>;
