import type { PluginCommand } from '../commands/catalog.ts';
import { type ChildrenPagePosition, MAX_CHILDREN_PAGE_SIZE } from '../types/children.ts';
import { readNodeLinks } from './links.ts';
import type { CommandHandler, NodeInfo } from './shared.ts';
import { getSceneNode, getTopFrame, matchName, serializeNode } from './shared.ts';

function getFields(params: Record<string, unknown>): Set<unknown> | undefined {
  return Array.isArray(params.fields) ? new Set(params.fields) : undefined;
}

function serializeNodeDetails(
  node: BaseNode,
  fields?: Set<unknown>,
  includeCornerDetails = false,
): Record<string, unknown> {
  const wanted = (field: string) => !fields || fields.has(field);
  const info: Record<string, unknown> = { ...serializeNode(node, true) };
  if (wanted('fills') && 'fills' in node) info.fills = node.fills;
  if (wanted('strokes') && 'strokes' in node) info.strokes = node.strokes;
  if (wanted('strokeWeight') && 'strokeWeight' in node) info.strokeWeight = node.strokeWeight;
  if (wanted('cornerRadius') && 'cornerRadius' in node) {
    if (node.cornerRadius === figma.mixed && includeCornerDetails && 'topLeftRadius' in node) {
      const corners = node as RectangleCornerMixin;
      info.cornerRadius = {
        topLeft: corners.topLeftRadius,
        topRight: corners.topRightRadius,
        bottomLeft: corners.bottomLeftRadius,
        bottomRight: corners.bottomRightRadius,
      };
    } else {
      info.cornerRadius = node.cornerRadius;
    }
  }
  if (wanted('characters') && 'characters' in node) info.characters = node.characters;
  if (wanted('fontSize') && 'fontSize' in node) info.fontSize = node.fontSize;
  if (wanted('fontName') && 'fontName' in node) info.fontName = node.fontName;
  if (wanted('effects') && 'effects' in node) info.effects = node.effects;
  if (wanted('constraints') && 'constraints' in node) info.constraints = node.constraints;
  if (wanted('layoutMode') && 'layoutMode' in node) info.layoutMode = node.layoutMode;
  if (wanted('childCount') && 'children' in node) info.childCount = node.children.length;
  if (wanted('absoluteBoundingBox') && 'absoluteBoundingBox' in node)
    info.absoluteBoundingBox = node.absoluteBoundingBox;
  if ((wanted('relativeTransform') || wanted('localPosition')) && 'relativeTransform' in node) {
    info.relativeTransform = node.relativeTransform;
    const transform = node.relativeTransform as Transform;
    info.localPosition = { x: transform[0][2], y: transform[1][2] };
  }

  return Object.fromEntries(
    Object.entries(info).filter(
      ([key, value]) => typeof value !== 'symbol' && (wanted(key) || ['id', 'name', 'type'].includes(key)),
    ),
  );
}

export const readingHandlers = {
  // Query Commands
  get_node: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');

    return serializeNodeDetails(node, getFields(p), Boolean(p.includeCornerDetails));
  },

  get_node_links: readNodeLinks,

  get_selection: async (p) => {
    const selection = figma.currentPage.selection;
    const fields = getFields(p);
    return {
      count: selection.length,
      nodes: selection.map((node) => (fields ? serializeNodeDetails(node, fields, true) : serializeNode(node, true))),
    };
  },

  get_current_page: async () => {
    const page = figma.currentPage;
    return {
      id: page.id,
      name: page.name,
      childCount: page.children.length,
      backgroundColor: page.backgrounds,
    };
  },

  get_pages: async () => {
    const pages = figma.root.children;
    return {
      count: pages.length,
      pages: pages.map((p) => ({ id: p.id, name: p.name, childCount: p.children.length })),
    };
  },

  set_current_page: async (p) => {
    const page = await figma.getNodeByIdAsync(p.pageId as string);
    if (page?.type !== 'PAGE') throw new Error('Page not found');
    await figma.setCurrentPageAsync(page);
    return { id: page.id, name: page.name };
  },

  find_nodes: async (p) => {
    const typeFilter = p.type as string | undefined;
    const namePattern = p.name as string | undefined;
    let searchRoot: ChildrenMixin = figma.currentPage;

    if (p.parentId) {
      const parent = await figma.getNodeByIdAsync(p.parentId as string);
      if (!parent || !('children' in parent)) throw new Error('Parent not found or has no children');
      searchRoot = parent as ChildrenMixin;
    }

    let nodes: SceneNode[];

    if (typeFilter) {
      nodes = searchRoot.findAllWithCriteria({ types: [typeFilter as NodeType] });
    } else {
      nodes = searchRoot.findAll();
    }

    if (namePattern) {
      nodes = nodes.filter((n) => matchName(n.name, namePattern));
    }

    const limit = (p.limit as number) || 100;
    const limited = nodes.slice(0, limit);
    const fields = getFields(p);

    return {
      count: nodes.length,
      returned: limited.length,
      nodes: limited.map((node) => (fields ? serializeNodeDetails(node, fields, true) : serializeNode(node))),
    };
  },

  get_children: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node || !('children' in node)) throw new Error('Node not found or has no children');

    const depth = (p.depth as number) || 1;
    const includeDetails = (p.includeDetails as boolean) || false;

    function getChildrenRecursive(parent: ChildrenMixin, currentDepth: number): NodeInfo[] {
      if (currentDepth > depth) return [];
      return parent.children.map((child) => {
        const info = serializeNode(child, includeDetails);
        if ('children' in child && currentDepth < depth) {
          info.children = getChildrenRecursive(child, currentDepth + 1);
        }
        return info;
      });
    }

    return {
      id: node.id,
      children: getChildrenRecursive(node as ChildrenMixin, 1),
    };
  },

  get_children_page: async (p) => {
    const limit = p.limit ?? MAX_CHILDREN_PAGE_SIZE;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_CHILDREN_PAGE_SIZE) {
      throw new Error(`Children page size must be an integer from 1 to ${MAX_CHILDREN_PAGE_SIZE}.`);
    }

    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');

    const children = 'children' in node ? node.children : [];
    const after = p.after as ChildrenPagePosition | undefined;
    const offset = after?.offset ?? 0;
    const end = children.length - offset;
    if (
      after !== undefined &&
      (!after ||
        !Number.isSafeInteger(offset) ||
        offset < 1 ||
        end < 1 ||
        after.total !== children.length ||
        typeof after.lastId !== 'string' ||
        children[end]?.id !== after.lastId)
    ) {
      throw new Error('Stale children cursor. Restart with the first page.');
    }

    // Figma provides children from back to front.
    const start = Math.max(0, end - limit);
    const nodes = children
      .slice(start, end)
      .reverse()
      .map((child) => ({
        id: child.id,
        name: child.name,
        type: child.type,
        childCount: 'children' in child ? child.children.length : 0,
      }));
    const next =
      start > 0 ? { offset: children.length - start, lastId: children[start]!.id, total: children.length } : null;
    return { parentId: node.id, nodes, next };
  },

  get_top_frame: async (p) => {
    const node = await figma.getNodeByIdAsync(p.nodeId as string);
    if (!node) throw new Error('Node not found');
    const topFrame = getTopFrame(node);
    if (!topFrame) return { topFrame: null };
    return {
      topFrame: {
        id: topFrame.id,
        name: topFrame.name,
        type: topFrame.type,
        x: topFrame.x,
        y: topFrame.y,
        width: topFrame.width,
        height: topFrame.height,
      },
    };
  },

  get_local_styles: async (p) => {
    const styleType = p.type as string | undefined;
    const styles: Array<{ id: string; name: string; type: string; key: string }> = [];

    if (!styleType || styleType === 'PAINT') {
      const paintStyles = await figma.getLocalPaintStylesAsync();
      styles.push(...paintStyles.map((s) => ({ id: s.id, name: s.name, type: 'PAINT', key: s.key })));
    }
    if (!styleType || styleType === 'TEXT') {
      const textStyles = await figma.getLocalTextStylesAsync();
      styles.push(...textStyles.map((s) => ({ id: s.id, name: s.name, type: 'TEXT', key: s.key })));
    }
    if (!styleType || styleType === 'EFFECT') {
      const effectStyles = await figma.getLocalEffectStylesAsync();
      styles.push(...effectStyles.map((s) => ({ id: s.id, name: s.name, type: 'EFFECT', key: s.key })));
    }
    if (!styleType || styleType === 'GRID') {
      const gridStyles = await figma.getLocalGridStylesAsync();
      styles.push(...gridStyles.map((s) => ({ id: s.id, name: s.name, type: 'GRID', key: s.key })));
    }

    return { count: styles.length, styles };
  },

  get_local_components: async (p) => {
    const components: Array<Record<string, unknown>> = [];
    const searchAllPages = p.allPages as boolean | undefined;

    function getPageName(node: BaseNode): string {
      let current: BaseNode | null = node;
      while (current && current.type !== 'PAGE') {
        current = current.parent;
      }
      return current ? current.name : '';
    }

    function getParentPath(node: BaseNode): string {
      const path: string[] = [];
      let current: BaseNode | null = node.parent;
      while (current && current.type !== 'PAGE') {
        path.unshift(current.name);
        current = current.parent;
      }
      return path.join('/');
    }

    function findComponents(node: BaseNode): void {
      if (node.type === 'COMPONENT') {
        const comp = node;
        const parent = comp.parent;
        const isVariant = parent && parent.type === 'COMPONENT_SET';

        let componentPropertyDefinitions: Record<string, unknown> | undefined;
        let variantProperties: Record<string, string> | null | undefined;

        if (!isVariant) {
          try {
            const props = comp.componentPropertyDefinitions;
            if (props && Object.keys(props).length > 0) {
              componentPropertyDefinitions = props;
            }
          } catch {
            // Unreadable component properties should not prevent listing other components.
          }
        } else {
          try {
            variantProperties = comp.variantProperties;
          } catch {
            // Ignore errors for broken variant sets
          }
        }

        components.push({
          id: comp.id,
          name: comp.name,
          key: comp.key,
          description: comp.description,
          remote: comp.remote,
          page: getPageName(comp),
          parentPath: getParentPath(comp),
          isVariant,
          variantProperties,
          componentSetName: isVariant && parent ? parent.name : undefined,
          width: comp.width,
          height: comp.height,
          componentPropertyDefinitions,
        });
      }
      if ('children' in node) {
        for (const child of node.children) {
          findComponents(child);
        }
      }
    }

    if (searchAllPages) {
      await figma.loadAllPagesAsync();
      for (const page of figma.root.children) {
        findComponents(page);
      }
    } else {
      findComponents(figma.currentPage);
    }
    return { count: components.length, components };
  },

  get_local_variables: async (p) => {
    const varType = p.type as VariableResolvedDataType | undefined;
    const variables = await figma.variables.getLocalVariablesAsync(varType);
    return {
      count: variables.length,
      variables: variables.map((v) => ({
        id: v.id,
        name: v.name,
        key: v.key,
        resolvedType: v.resolvedType,
        description: v.description,
      })),
    };
  },

  get_variable_collections: async () => {
    const collections = await figma.variables.getLocalVariableCollectionsAsync();
    return {
      count: collections.length,
      collections: collections.map((c) => ({
        id: c.id,
        name: c.name,
        key: c.key,
        modes: c.modes,
        variableIds: c.variableIds,
      })),
    };
  },

  // Export Commands
  export_node: async (p) => {
    const node = await getSceneNode(p.nodeId as string);
    const format = (p.format as 'PNG' | 'JPG' | 'SVG' | 'PDF') || 'PNG';
    const scale = (p.scale as number) || 1;

    let settings: ExportSettings;
    if (format === 'SVG') {
      settings = { format: 'SVG' };
    } else if (format === 'PDF') {
      settings = { format: 'PDF' };
    } else {
      settings = { format, constraint: { type: 'SCALE', value: scale } };
    }

    const bytes = await node.exportAsync(settings);
    const base64 = figma.base64Encode(bytes);
    return { format, base64, size: bytes.length };
  },

  // Component Set Variants Command
  get_component_set_variants: async (p) => {
    const componentSet = await figma.importComponentSetByKeyAsync(p.componentSetKey as string);

    // Parse variant properties from component name (format: "Prop1=Value1, Prop2=Value2")
    function parseVariantName(name: string): Record<string, string> {
      const props: Record<string, string> = {};
      const pairs = name.split(', ');
      for (const pair of pairs) {
        const [key, value] = pair.split('=');
        if (key && value) {
          props[key] = value;
        }
      }
      return props;
    }
    const variants = componentSet.children
      .filter((child): child is ComponentNode => child.type === 'COMPONENT')
      .map((comp) => ({
        id: comp.id,
        name: comp.name,
        key: comp.key,
        variantProperties: parseVariantName(comp.name),
      }));

    return {
      componentSetId: componentSet.id,
      componentSetName: componentSet.name,
      componentSetKey: componentSet.key,
      variantGroupProperties: componentSet.componentPropertyDefinitions,
      count: variants.length,
      variants,
    };
  },

  // Font Commands
  list_available_fonts: async () => {
    const fonts = await figma.listAvailableFontsAsync();
    return {
      count: fonts.length,
      fonts: fonts.map((f) => ({
        family: f.fontName.family,
        style: f.fontName.style,
      })),
    };
  },

  // Selection Colors Command
  get_selection_colors: async () => {
    const colors = figma.getSelectionColors();
    if (!colors) return { paints: [], styles: [] };
    return {
      paints: colors.paints || [],
      styles: colors.styles || [],
    };
  },
} satisfies Partial<Record<PluginCommand, CommandHandler>>;
