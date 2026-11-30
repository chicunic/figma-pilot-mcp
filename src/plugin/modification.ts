import type { PluginCommand } from '../commands/catalog.ts';
import type { CommandHandler } from './shared.ts';
import {
  createImagePaint,
  eventSubscriptions,
  getNode,
  getNodesParent,
  getSceneNode,
  getSceneNodes,
  getTextNode,
  loadTextFont,
  moveStyleAfter,
  performBooleanOperation,
} from './shared.ts';

function createGradientPaint(params: Record<string, unknown>): GradientPaint {
  const stops = params.gradientStops as Array<{ position: number; color: RGBA }>;
  return {
    type: params.gradientType as GradientPaint['type'],
    gradientStops: stops.map(({ position, color }) => ({
      position,
      color: { r: color.r, g: color.g, b: color.b, a: color.a ?? 1 },
    })),
    gradientTransform: (params.gradientTransform as Transform) || [
      [1, 0, 0],
      [0, 1, 0],
    ],
  };
}

export const modificationHandlers = {
  // Modify Commands
  set_fill_color: async (p) => {
    const node = await getNode(p.nodeId as string, 'fills');
    const opacity = p.a !== undefined ? (p.a as number) : 1;
    (node as GeometryMixin).fills = [
      { type: 'SOLID', color: { r: p.r as number, g: p.g as number, b: p.b as number }, opacity },
    ];
    return { id: node.id };
  },

  set_stroke_color: async (p) => {
    const node = await getNode(p.nodeId as string, 'strokes');
    const geo = node as GeometryMixin;
    const opacity = p.a !== undefined ? (p.a as number) : 1;
    geo.strokes = [{ type: 'SOLID', color: { r: p.r as number, g: p.g as number, b: p.b as number }, opacity }];
    geo.strokeWeight = (p.strokeWeight as number) || 1;
    return { id: node.id };
  },

  set_gradient_fill: async (p) => {
    const node = await getNode(p.nodeId as string, 'fills');
    (node as GeometryMixin).fills = [createGradientPaint(p)];
    return { id: node.id };
  },

  set_gradient_stroke: async (p) => {
    const node = await getNode(p.nodeId as string, 'strokes');
    const geo = node as GeometryMixin;
    geo.strokes = [createGradientPaint(p)];
    if (p.strokeWeight !== undefined) geo.strokeWeight = p.strokeWeight as number;
    return { id: node.id };
  },

  set_image_fill: async (p) => {
    const node = await getNode(p.nodeId as string, 'fills');
    let imageHash: string;
    if (p.imageHash) {
      imageHash = p.imageHash as string;
    } else if (p.base64) {
      const imageData = figma.base64Decode(p.base64 as string);
      const image = figma.createImage(imageData);
      imageHash = image.hash;
    } else if (p.url) {
      const image = await figma.createImageAsync(p.url as string);
      imageHash = image.hash;
    } else {
      throw new Error('Must provide imageHash, base64, or url');
    }
    (node as GeometryMixin).fills = [createImagePaint(imageHash, p)];
    return { id: node.id, imageHash };
  },

  set_image_filters: async (p) => {
    const node = await getNode(p.nodeId as string, 'fills');
    const fills = (node as GeometryMixin).fills;
    if (!Array.isArray(fills)) throw new Error('Node has no fills');
    const fillIndex = (p.fillIndex as number) ?? 0;
    const fill = fills[fillIndex];
    if (fill?.type !== 'IMAGE') throw new Error('No IMAGE fill at specified index');
    const newFills = fills.slice();
    newFills[fillIndex] = { ...fill, filters: p.filters as ImageFilters };
    (node as GeometryMixin).fills = newFills;
    return { id: node.id };
  },

  set_corner_radius: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');
    if (!('cornerRadius' in node)) throw new Error(`${node.type} nodes do not support corner radius.`);
    (node as CornerMixin).cornerRadius = p.radius as number;
    return { id: node.id };
  },

  set_individual_corner_radius: async (p) => {
    const node = await getNode(p.nodeId as string, 'topLeftRadius');
    const corner = node as RectangleCornerMixin;
    if (p.topLeft !== undefined) corner.topLeftRadius = p.topLeft as number;
    if (p.topRight !== undefined) corner.topRightRadius = p.topRight as number;
    if (p.bottomLeft !== undefined) corner.bottomLeftRadius = p.bottomLeft as number;
    if (p.bottomRight !== undefined) corner.bottomRightRadius = p.bottomRight as number;
    return { id: node.id };
  },

  move_node: async (p) => {
    const node = await getNode(p.nodeId as string, 'x');
    const scene = node as SceneNode;
    scene.x = p.x as number;
    scene.y = p.y as number;
    return { id: node.id, x: scene.x, y: scene.y };
  },

  resize_node: async (p) => {
    const node = await getNode(p.nodeId as string, 'resize');
    (node as LayoutMixin).resize(p.width as number, p.height as number);
    return { id: node.id, width: p.width, height: p.height };
  },

  set_rotation: async (p) => {
    const node = await getNode(p.nodeId as string, 'rotation');
    (node as LayoutMixin).rotation = p.rotation as number;
    return { id: node.id, rotation: p.rotation };
  },

  set_opacity: async (p) => {
    const node = await getNode(p.nodeId as string, 'opacity');
    (node as BlendMixin).opacity = p.opacity as number;
    return { id: node.id, opacity: p.opacity };
  },

  set_blend_mode: async (p) => {
    const node = await getNode(p.nodeId as string, 'blendMode');
    (node as BlendMixin).blendMode = p.blendMode as BlendMode;
    return { id: node.id, blendMode: p.blendMode };
  },

  set_visible: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    node.visible = p.visible as boolean;
    return { id: node.id, visible: node.visible };
  },

  set_locked: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    node.locked = p.locked as boolean;
    return { id: node.id, locked: node.locked };
  },

  set_name: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');
    node.name = p.name as string;
    return { id: node.id, name: node.name };
  },

  set_auto_layout: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'FRAME') throw new Error('Node not found or not a frame');
    const frame = node;

    if (p.mode === 'NONE') {
      frame.layoutMode = 'NONE';
    } else {
      frame.layoutMode = p.mode as 'HORIZONTAL' | 'VERTICAL';
      frame.primaryAxisAlignItems = (p.primaryAxisAlignItems as 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN') || 'MIN';
      frame.counterAxisAlignItems = (p.counterAxisAlignItems as 'MIN' | 'CENTER' | 'MAX' | 'BASELINE') || 'MIN';
      frame.itemSpacing = p.itemSpacing !== undefined ? (p.itemSpacing as number) : 0;
      if (p.padding) {
        const pad = p.padding as Record<string, number>;
        frame.paddingTop = pad.top !== undefined ? pad.top : 0;
        frame.paddingRight = pad.right !== undefined ? pad.right : 0;
        frame.paddingBottom = pad.bottom !== undefined ? pad.bottom : 0;
        frame.paddingLeft = pad.left !== undefined ? pad.left : 0;
      }
      if (p.primaryAxisSizingMode) frame.primaryAxisSizingMode = p.primaryAxisSizingMode as 'FIXED' | 'AUTO';
      if (p.counterAxisSizingMode) frame.counterAxisSizingMode = p.counterAxisSizingMode as 'FIXED' | 'AUTO';
    }
    return { id: node.id, layoutMode: frame.layoutMode };
  },

  set_constraints: async (p) => {
    const node = await getNode(p.nodeId as string, 'constraints');
    const constraint = node as ConstraintMixin;
    constraint.constraints = {
      horizontal: (p.horizontal as ConstraintType) || 'MIN',
      vertical: (p.vertical as ConstraintType) || 'MIN',
    };
    return { id: node.id };
  },

  set_effects: async (p) => {
    const node = await getNode(p.nodeId as string, 'effects');
    (node as BlendMixin).effects = p.effects as Effect[];
    return { id: node.id };
  },

  add_drop_shadow: async (p) => {
    const node = await getNode(p.nodeId as string, 'effects');
    const blend = node as BlendMixin;
    const shadow: DropShadowEffect = {
      type: 'DROP_SHADOW',
      color: {
        r: p.r !== undefined ? (p.r as number) : 0,
        g: p.g !== undefined ? (p.g as number) : 0,
        b: p.b !== undefined ? (p.b as number) : 0,
        a: p.a !== undefined ? (p.a as number) : 0.25,
      },
      offset: {
        x: p.offsetX !== undefined ? (p.offsetX as number) : 0,
        y: p.offsetY !== undefined ? (p.offsetY as number) : 4,
      },
      radius: p.radius !== undefined ? (p.radius as number) : 4,
      spread: p.spread !== undefined ? (p.spread as number) : 0,
      visible: true,
      blendMode: 'NORMAL',
    };
    blend.effects = [...blend.effects, shadow];
    return { id: node.id };
  },

  add_blur: async (p) => {
    const node = await getNode(p.nodeId as string, 'effects');
    const blend = node as BlendMixin;
    const blur: BlurEffect = {
      type: (p.type as 'LAYER_BLUR' | 'BACKGROUND_BLUR') || 'LAYER_BLUR',
      blurType: 'NORMAL',
      radius: p.radius !== undefined ? (p.radius as number) : 10,
      visible: true,
    };
    blend.effects = [...blend.effects, blur];
    return { id: node.id };
  },

  clear_effects: async (p) => {
    const node = await getNode(p.nodeId as string, 'effects');
    (node as BlendMixin).effects = [];
    return { id: node.id };
  },

  delete_node: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');
    const id = node.id;
    node.remove();
    return { id, deleted: true };
  },

  clone_node: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    const clone = node.clone();
    if (p.x !== undefined) clone.x = p.x as number;
    if (p.y !== undefined) clone.y = p.y as number;
    if (p.name) clone.name = p.name as string;
    return { id: clone.id, name: clone.name };
  },

  // Group Commands
  group_nodes: async (p) => {
    const nodes = await getSceneNodes(p.nodeIds as string[]);
    if (nodes.length === 0) throw new Error('No nodes to group');
    const group = figma.group(nodes, getNodesParent(nodes));
    if (p.name) group.name = p.name as string;
    return { id: group.id, name: group.name };
  },

  ungroup_node: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'GROUP') throw new Error('Node not found or not a group');
    const group = node;
    const childIds = group.children.map((c) => c.id);
    figma.ungroup(group);
    return { ungrouped: true, childIds };
  },

  flatten_node: async (p) => {
    const nodes = await getSceneNodes(p.nodeIds as string[]);
    if (nodes.length === 0) throw new Error('No nodes to flatten');
    const flattened = figma.flatten(nodes, getNodesParent(nodes));
    return { id: flattened.id, name: flattened.name };
  },

  // Boolean Operations
  boolean_union: async (p) => performBooleanOperation(p.nodeIds as string[], figma.union),
  boolean_subtract: async (p) => performBooleanOperation(p.nodeIds as string[], figma.subtract),
  boolean_intersect: async (p) => performBooleanOperation(p.nodeIds as string[], figma.intersect),
  boolean_exclude: async (p) => performBooleanOperation(p.nodeIds as string[], figma.exclude),

  // Text Commands
  set_text_content: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.characters = p.characters as string;
    return { id: node.id, characters: node.characters };
  },

  set_font_size: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.fontSize = p.fontSize as number;
    return { id: node.id, fontSize: node.fontSize };
  },

  set_font_name: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    const fontName: FontName = {
      family: p.family as string,
      style: (p.style as string) || 'Regular',
    };
    await figma.loadFontAsync(fontName);
    node.fontName = fontName;
    return { id: node.id, fontName };
  },

  set_font_weight: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    const weightToStyle: Record<number, string> = {
      100: 'Thin',
      200: 'ExtraLight',
      300: 'Light',
      400: 'Regular',
      500: 'Medium',
      600: 'SemiBold',
      700: 'Bold',
      800: 'ExtraBold',
      900: 'Black',
    };
    const currentFont = node.fontName;
    if (currentFont === figma.mixed) throw new Error('Mixed fonts not supported');
    const style = weightToStyle[p.fontWeight as number] || 'Regular';
    const fontName: FontName = { family: currentFont.family, style };
    await figma.loadFontAsync(fontName);
    node.fontName = fontName;
    return { id: node.id, fontWeight: p.fontWeight };
  },

  set_text_color: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    const opacity = p.a !== undefined ? (p.a as number) : 1;
    node.fills = [{ type: 'SOLID', color: { r: p.r as number, g: p.g as number, b: p.b as number }, opacity }];
    return { id: node.id };
  },

  set_line_height: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    if (p.unit === 'AUTO') {
      node.lineHeight = { unit: 'AUTO' };
    } else {
      node.lineHeight = { unit: p.unit as 'PIXELS' | 'PERCENT', value: p.lineHeight as number };
    }
    return { id: node.id };
  },

  set_letter_spacing: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.letterSpacing = { unit: p.unit as 'PIXELS' | 'PERCENT', value: p.letterSpacing as number };
    return { id: node.id };
  },

  set_text_align: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    if (p.horizontal) node.textAlignHorizontal = p.horizontal as 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';
    if (p.vertical) node.textAlignVertical = p.vertical as 'TOP' | 'CENTER' | 'BOTTOM';
    return { id: node.id };
  },

  set_text_decoration: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.textDecoration = p.decoration as 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH';
    return { id: node.id };
  },

  set_text_case: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.textCase = p.textCase as 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE' | 'SMALL_CAPS' | 'SMALL_CAPS_FORCED';
    return { id: node.id };
  },

  // Viewport Commands
  get_viewport: async () => {
    return {
      center: figma.viewport.center,
      zoom: figma.viewport.zoom,
      bounds: figma.viewport.bounds,
    };
  },

  set_viewport: async (p) => {
    if (p.center) {
      figma.viewport.center = p.center as Vector;
    }
    if (p.zoom) {
      figma.viewport.zoom = p.zoom as number;
    }
    return {
      center: figma.viewport.center,
      zoom: figma.viewport.zoom,
    };
  },

  scroll_to_node: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    figma.viewport.scrollAndZoomIntoView([node]);
    return { id: node.id };
  },

  // Style Commands
  create_paint_style: async (p) => {
    const style = figma.createPaintStyle();
    style.name = p.name as string;
    if (p.color) {
      const c = p.color as { r: number; g: number; b: number; a?: number };
      const opacity = c.a !== undefined ? c.a : 1;
      style.paints = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity }];
    }
    return { id: style.id, name: style.name, key: style.key };
  },

  create_text_style: async (p) => {
    const style = figma.createTextStyle();
    style.name = p.name as string;
    const fontName: FontName = {
      family: (p.fontFamily as string) || 'Inter',
      style: (p.fontStyle as string) || 'Regular',
    };
    await figma.loadFontAsync(fontName);
    style.fontName = fontName;
    if (p.fontSize) style.fontSize = p.fontSize as number;
    return { id: style.id, name: style.name, key: style.key };
  },

  apply_paint_style: async (p) => {
    const node = await getNode(p.nodeId as string, 'setFillStyleIdAsync');
    const style = await figma.getStyleByIdAsync(p.styleId as string);
    if (style?.type !== 'PAINT') throw new Error('Paint style not found');
    await (node as MinimalFillsMixin).setFillStyleIdAsync(style.id);
    return { id: node.id };
  },

  apply_text_style: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    const style = await figma.getStyleByIdAsync(p.styleId as string);
    if (style?.type !== 'TEXT') throw new Error('Text style not found');
    await node.setTextStyleIdAsync(style.id);
    return { id: node.id };
  },

  // Selection Commands
  set_selection: async (p) => {
    const nodes = await getSceneNodes(p.nodeIds as string[]);
    figma.currentPage.selection = nodes;
    return { count: nodes.length };
  },

  // Notification Commands
  notify: async (p) => {
    const message = p.message as string;
    const options: NotificationOptions = {};
    if (p.timeout) options.timeout = p.timeout as number;
    if (p.error) options.error = p.error as boolean;
    figma.notify(message, options);
    return { notified: true };
  },

  // Layout Sizing Commands
  set_layout_sizing: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('layoutSizingHorizontal' in node)) throw new Error('Node does not support layout sizing');
    const layoutNode = node as SceneNode & {
      layoutSizingHorizontal: 'FIXED' | 'HUG' | 'FILL';
      layoutSizingVertical: 'FIXED' | 'HUG' | 'FILL';
    };
    if (p.horizontal) layoutNode.layoutSizingHorizontal = p.horizontal as 'FIXED' | 'HUG' | 'FILL';
    if (p.vertical) layoutNode.layoutSizingVertical = p.vertical as 'FIXED' | 'HUG' | 'FILL';
    return {
      id: node.id,
      layoutSizingHorizontal: layoutNode.layoutSizingHorizontal,
      layoutSizingVertical: layoutNode.layoutSizingVertical,
    };
  },

  set_min_max_size: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('minWidth' in node)) throw new Error('Node does not support min/max size');
    const sizeNode = node as SceneNode & {
      minWidth: number | null;
      maxWidth: number | null;
      minHeight: number | null;
      maxHeight: number | null;
    };
    if (p.minWidth !== undefined) sizeNode.minWidth = p.minWidth as number | null;
    if (p.maxWidth !== undefined) sizeNode.maxWidth = p.maxWidth as number | null;
    if (p.minHeight !== undefined) sizeNode.minHeight = p.minHeight as number | null;
    if (p.maxHeight !== undefined) sizeNode.maxHeight = p.maxHeight as number | null;
    return {
      id: node.id,
      minWidth: sizeNode.minWidth,
      maxWidth: sizeNode.maxWidth,
      minHeight: sizeNode.minHeight,
      maxHeight: sizeNode.maxHeight,
    };
  },

  set_layout_align: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('layoutAlign' in node)) throw new Error('Node does not support layout align');
    const layoutNode = node as SceneNode & { layoutAlign: 'INHERIT' | 'STRETCH'; layoutGrow: number };
    if (p.layoutAlign) layoutNode.layoutAlign = p.layoutAlign as 'INHERIT' | 'STRETCH';
    if (p.layoutGrow !== undefined) layoutNode.layoutGrow = p.layoutGrow as number;
    return { id: node.id, layoutAlign: layoutNode.layoutAlign, layoutGrow: layoutNode.layoutGrow };
  },

  set_layout_positioning: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('layoutPositioning' in node)) throw new Error('Node does not support layout positioning');
    (node as SceneNode & { layoutPositioning: 'AUTO' | 'ABSOLUTE' }).layoutPositioning = p.positioning as
      | 'AUTO'
      | 'ABSOLUTE';
    return { id: node.id, layoutPositioning: p.positioning };
  },

  // Node Hierarchy Commands
  append_child: async (p) => {
    const parent = await figma.getNodeByIdAsync(p.parentId as string);
    if (!parent || !('appendChild' in parent)) throw new Error('Parent not found or cannot have children');
    const child = await getSceneNode(p.childId as string);
    (parent as ChildrenMixin).appendChild(child);
    return { parentId: parent.id, childId: child.id };
  },

  insert_child: async (p) => {
    const parent = await figma.getNodeByIdAsync(p.parentId as string);
    if (!parent || !('insertChild' in parent)) throw new Error('Parent not found or cannot have children');
    const child = await getSceneNode(p.childId as string);
    (parent as ChildrenMixin).insertChild(p.index as number, child);
    return { parentId: parent.id, childId: child.id, index: p.index };
  },

  reorder_child: async (p) => {
    const parent = await figma.getNodeByIdAsync(p.parentId as string);
    if (!parent || !('insertChild' in parent)) throw new Error('Parent not found or cannot have children');
    const child = await getSceneNode(p.childId as string);
    if (child.parent?.id !== parent.id) throw new Error('Child is not a direct child of parent');
    (parent as ChildrenMixin).insertChild(p.index as number, child);
    return { parentId: parent.id, childId: child.id, index: p.index };
  },

  // Instance Commands
  detach_instance: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'INSTANCE') throw new Error('Node not found or not an instance');
    const detached = node.detachInstance();
    return { id: detached.id, name: detached.name, type: detached.type };
  },

  reset_overrides: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'INSTANCE') throw new Error('Node not found or not an instance');
    node.resetOverrides();
    return { id: node.id, reset: true };
  },

  swap_component: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'INSTANCE') throw new Error('Node not found or not an instance');
    const component = await figma.importComponentByKeyAsync(p.componentKey as string);
    node.swapComponent(component);
    return { id: node.id, newComponentKey: p.componentKey };
  },

  // Additional Properties Commands
  set_clips_content: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || !('clipsContent' in node)) throw new Error('Node not found or does not support clipsContent');
    (node as FrameNode).clipsContent = p.clipsContent as boolean;
    return { id: node.id, clipsContent: p.clipsContent };
  },

  set_layout_wrap: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'FRAME') throw new Error('Node not found or not a frame');
    const frame = node;
    frame.layoutWrap = p.wrap as 'NO_WRAP' | 'WRAP';
    if (p.counterAxisSpacing !== undefined) frame.counterAxisSpacing = p.counterAxisSpacing as number;
    if (p.counterAxisAlignContent)
      frame.counterAxisAlignContent = p.counterAxisAlignContent as 'AUTO' | 'SPACE_BETWEEN';
    return { id: node.id, layoutWrap: frame.layoutWrap };
  },

  set_overflow: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || !('overflowDirection' in node)) throw new Error('Node not found or does not support overflow');
    (node as FrameNode).overflowDirection = p.direction as 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'BOTH';
    return { id: node.id, overflowDirection: p.direction };
  },

  set_guides: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || !('guides' in node)) throw new Error('Node not found or does not support guides');
    (node as FrameNode | PageNode).guides = p.guides as Guide[];
    return { id: node.id, guidesCount: (p.guides as Guide[]).length };
  },

  // Style Commands (Additional)
  create_effect_style: async (p) => {
    const style = figma.createEffectStyle();
    style.name = p.name as string;
    if (p.effects) style.effects = p.effects as Effect[];
    return { id: style.id, name: style.name, key: style.key };
  },

  create_grid_style: async (p) => {
    const style = figma.createGridStyle();
    style.name = p.name as string;
    if (p.layoutGrids) style.layoutGrids = p.layoutGrids as LayoutGrid[];
    return { id: style.id, name: style.name, key: style.key };
  },

  apply_effect_style: async (p) => {
    const node = await getNode(p.nodeId as string, 'effectStyleId');
    const style = await figma.getStyleByIdAsync(p.styleId as string);
    if (style?.type !== 'EFFECT') throw new Error('Effect style not found');
    await (node as BlendMixin).setEffectStyleIdAsync(style.id);
    return { id: node.id };
  },

  apply_grid_style: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || !('gridStyleId' in node)) throw new Error('Node not found or does not support grid style');
    const style = await figma.getStyleByIdAsync(p.styleId as string);
    if (style?.type !== 'GRID') throw new Error('Grid style not found');
    await (node as FrameNode).setGridStyleIdAsync(style.id);
    return { id: node.id };
  },

  // Variable Binding Commands
  set_bound_variable: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const field = p.field as VariableBindableNodeField;
    node.setBoundVariable(field, variable);
    return { id: node.id, field, variableId: variable.id };
  },

  // Component Properties Commands
  get_component_properties: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || (node.type !== 'INSTANCE' && node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET')) {
      throw new Error('Node not found or not a component/instance');
    }
    if (node.type === 'INSTANCE') {
      return { id: node.id, properties: node.componentProperties };
    }
    return {
      id: node.id,
      propertyDefinitions: node.componentPropertyDefinitions,
    };
  },

  set_component_properties: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (node?.type !== 'INSTANCE') throw new Error('Node not found or not an instance');
    const instance = node;
    const properties = p.properties as Record<string, string | boolean>;
    instance.setProperties(properties);
    return { id: node.id, properties };
  },

  // Export Settings Commands
  set_export_settings: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('exportSettings' in node)) throw new Error('Node does not support export settings');
    (node as SceneNode & ExportMixin).exportSettings = p.settings as ExportSettings[];
    return { id: node.id, settingsCount: (p.settings as ExportSettings[]).length };
  },

  get_export_settings: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('exportSettings' in node)) throw new Error('Node does not support export settings');
    return { id: node.id, exportSettings: (node as SceneNode & ExportMixin).exportSettings };
  },

  // Reactions (Prototype) Commands
  get_reactions: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('reactions' in node)) throw new Error('Node does not support reactions');
    return { id: node.id, reactions: (node as SceneNode & ReactionMixin).reactions };
  },

  set_reactions: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    if (!('reactions' in node)) throw new Error('Node does not support reactions');
    await (node as SceneNode & ReactionMixin).setReactionsAsync(p.reactions as Reaction[]);
    return { id: node.id, reactionsCount: (p.reactions as Reaction[]).length };
  },

  // Team Library Commands
  get_library_variable_collections: async () => {
    const collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
    return {
      count: collections.length,
      collections: collections.map((c) => ({
        key: c.key,
        name: c.name,
        libraryName: c.libraryName,
      })),
    };
  },

  get_library_variables: async (p) => {
    const variables = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(p.collectionKey as string);
    return {
      count: variables.length,
      variables: variables.map((v) => ({
        key: v.key,
        name: v.name,
        resolvedType: v.resolvedType,
      })),
    };
  },

  import_component: async (p) => {
    const component = await figma.importComponentByKeyAsync(p.componentKey as string);
    return {
      id: component.id,
      name: component.name,
      key: component.key,
      description: component.description,
    };
  },

  import_component_set: async (p) => {
    const componentSet = await figma.importComponentSetByKeyAsync(p.componentSetKey as string);
    return {
      id: componentSet.id,
      name: componentSet.name,
      key: componentSet.key,
      description: componentSet.description,
    };
  },

  import_style: async (p) => {
    const style = await figma.importStyleByKeyAsync(p.styleKey as string);
    return {
      id: style.id,
      name: style.name,
      key: style.key,
      type: style.type,
    };
  },

  import_variable: async (p) => {
    const variable = await figma.variables.importVariableByKeyAsync(p.variableKey as string);
    return {
      id: variable.id,
      name: variable.name,
      key: variable.key,
      resolvedType: variable.resolvedType,
    };
  },

  // Variable Creation Commands
  create_variable_collection: async (p) => {
    const collection = figma.variables.createVariableCollection(p.name as string);
    return {
      id: collection.id,
      name: collection.name,
      key: collection.key,
      modes: collection.modes,
    };
  },

  create_variable: async (p) => {
    const collection = await figma.variables.getVariableCollectionByIdAsync(p.collectionId as string);
    if (!collection) throw new Error('Variable collection not found');
    const variable = figma.variables.createVariable(
      p.name as string,
      collection,
      p.resolvedType as VariableResolvedDataType,
    );
    return {
      id: variable.id,
      name: variable.name,
      key: variable.key,
      resolvedType: variable.resolvedType,
    };
  },

  set_variable_value: async (p) => {
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const modeId = p.modeId as string;
    variable.setValueForMode(modeId, p.value as VariableValue);
    return { id: variable.id, modeId, value: p.value };
  },

  create_variable_alias: async (p) => {
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const alias = figma.variables.createVariableAlias(variable);
    return { type: alias.type, id: alias.id };
  },

  set_bound_variable_for_paint: async (p) => {
    const node = await getNode(p.nodeId as string, 'fills');
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const fills = (node as GeometryMixin).fills;
    if (!Array.isArray(fills) || fills.length === 0) throw new Error('Node has no fills');
    const fillIndex = (p.fillIndex as number) || 0;
    const fill = fills[fillIndex];
    if (fill?.type !== 'SOLID') throw new Error('Fill at index is not a solid paint');
    const newFills = [...fills];
    newFills[fillIndex] = figma.variables.setBoundVariableForPaint(fill, 'color', variable);
    (node as GeometryMixin).fills = newFills;
    return { id: node.id, fillIndex };
  },

  set_bound_variable_for_effect: async (p) => {
    const node = await getNode(p.nodeId as string, 'effects');
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const effects = (node as BlendMixin).effects;
    if (!Array.isArray(effects) || effects.length === 0) throw new Error('Node has no effects');
    const effectIndex = (p.effectIndex as number) || 0;
    const effect = effects[effectIndex];
    if (!effect) throw new Error('Effect at index not found');
    const field = p.field as VariableBindableEffectField;
    const newEffects = [...effects];
    newEffects[effectIndex] = figma.variables.setBoundVariableForEffect(effect, field, variable);
    (node as BlendMixin).effects = newEffects;
    return { id: node.id, effectIndex, field };
  },

  set_bound_variable_for_layout_grid: async (p) => {
    const node = await getNode(p.nodeId as string, 'layoutGrids');
    const variable = await figma.variables.getVariableByIdAsync(p.variableId as string);
    if (!variable) throw new Error('Variable not found');
    const grids = (node as FrameNode).layoutGrids;
    if (!Array.isArray(grids) || grids.length === 0) throw new Error('Node has no layout grids');
    const gridIndex = (p.gridIndex as number) || 0;
    const grid = grids[gridIndex];
    if (!grid) throw new Error('Grid at index not found');
    const field = p.field as VariableBindableLayoutGridField;
    const newGrids = [...grids];
    newGrids[gridIndex] = figma.variables.setBoundVariableForLayoutGrid(grid, field, variable);
    (node as FrameNode).layoutGrids = newGrids;
    return { id: node.id, gridIndex, field };
  },

  // Team Library Commands
  import_style_by_key: async (p) => {
    const key = p.key as string;
    const style = await figma.importStyleByKeyAsync(key);
    return { id: style.id, name: style.name, type: style.type, key: style.key };
  },

  import_variable_by_key: async (p) => {
    const key = p.key as string;
    const variable = await figma.variables.importVariableByKeyAsync(key);
    return {
      id: variable.id,
      name: variable.name,
      key: variable.key,
      resolvedType: variable.resolvedType,
      scopes: variable.scopes,
    };
  },

  // Combine As Variants Command
  combine_as_variants: async (p) => {
    const nodeIds = p.nodeIds as string[];
    const nodes: ComponentNode[] = [];
    for (const id of nodeIds) {
      const node = await figma.getNodeByIdAsync(id);
      if (node?.type !== 'COMPONENT') throw new Error(`Node not found or not a component: ${id}`);
      nodes.push(node);
    }
    if (nodes.length < 2) throw new Error('Need at least 2 components to combine as variants');
    const componentSet = figma.combineAsVariants(nodes, getNodesParent(nodes));
    return { id: componentSet.id, name: componentSet.name, key: componentSet.key };
  },

  // Text Paragraph Commands
  set_paragraph_indent: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.paragraphIndent = p.paragraphIndent as number;
    return { id: node.id, paragraphIndent: node.paragraphIndent };
  },

  set_paragraph_spacing: async (p) => {
    const node = await getTextNode(p.nodeId as string);
    await loadTextFont(node);
    node.paragraphSpacing = p.paragraphSpacing as number;
    return { id: node.id, paragraphSpacing: node.paragraphSpacing };
  },

  // Utility Commands
  parse_color: async (p) => {
    const color = p.color as string;
    const rgb = figma.util.rgb(color);
    return { r: rgb.r, g: rgb.g, b: rgb.b };
  },

  parse_color_rgba: async (p) => {
    const color = p.color as string;
    const rgba = figma.util.rgba(color);
    return { r: rgba.r, g: rgba.g, b: rgba.b, a: rgba.a };
  },

  create_solid_paint: async (p) => {
    const color = p.color as string;
    const overrides = p.overrides as Partial<SolidPaint> | undefined;
    const paint = figma.util.solidPaint(color, overrides);
    return paint;
  },

  // Style Ordering Commands
  move_paint_style_after: async (p) =>
    moveStyleAfter<PaintStyle>(
      p.targetStyleId as string,
      p.referenceStyleId as string,
      'PAINT',
      figma.moveLocalPaintStyleAfter,
    ),

  move_text_style_after: async (p) =>
    moveStyleAfter<TextStyle>(
      p.targetStyleId as string,
      p.referenceStyleId as string,
      'TEXT',
      figma.moveLocalTextStyleAfter,
    ),

  move_effect_style_after: async (p) =>
    moveStyleAfter<EffectStyle>(
      p.targetStyleId as string,
      p.referenceStyleId as string,
      'EFFECT',
      figma.moveLocalEffectStyleAfter,
    ),

  move_grid_style_after: async (p) =>
    moveStyleAfter<GridStyle>(
      p.targetStyleId as string,
      p.referenceStyleId as string,
      'GRID',
      figma.moveLocalGridStyleAfter,
    ),

  // Event Subscription Commands
  subscribe_event: async (p) => {
    const eventType = p.eventType as keyof typeof eventSubscriptions;
    if (!(eventType in eventSubscriptions)) {
      throw new Error(`Invalid event type: ${eventType}`);
    }
    eventSubscriptions[eventType] = true;
    return { subscribed: true, eventType };
  },

  unsubscribe_event: async (p) => {
    const eventType = p.eventType as keyof typeof eventSubscriptions;
    if (!(eventType in eventSubscriptions)) {
      throw new Error(`Invalid event type: ${eventType}`);
    }
    eventSubscriptions[eventType] = false;
    return { unsubscribed: true, eventType };
  },

  get_event_subscriptions: async () => {
    return { subscriptions: eventSubscriptions };
  },
} satisfies Partial<Record<PluginCommand, CommandHandler>>;
