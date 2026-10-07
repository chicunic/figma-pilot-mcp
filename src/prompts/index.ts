import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export function registerPrompts(server: McpServer): void {
  function registerPrompt(name: string, description: string, text: string): void {
    server.registerPrompt(name, { description }, () => ({
      messages: [{ role: 'assistant', content: { type: 'text', text } }],
    }));
  }

  registerPrompt(
    'quick_start',
    'Get started with Figma Pilot MCP',
    `# Figma Pilot MCP - Quick Start

## Step 1: Connect to Figma
1. Open a Figma file in Figma Desktop
2. Run the Figma Pilot plugin (Plugins → Development → Figma Pilot)
3. Copy the channel name from the plugin UI
4. Use \`pilot_connect\` with the channel name

\`\`\`
pilot_connect({ channel: "figma-pilot-your-channel" })
\`\`\`

## Step 2: Read the Design
\`\`\`
pilot_get_selection()     // Get selected nodes
pilot_get_current_page()  // Get current page info
pilot_find_nodes({ type: "FRAME" })  // Find all frames
\`\`\`

## Step 3: Create Elements
\`\`\`
pilot_create_shape({ type: "FRAME", name: "Card", width: 300, height: 200 })
pilot_create_text({ characters: "Hello", x: 10, y: 10 })
pilot_create_shape({ type: "RECTANGLE", width: 100, height: 50 })
\`\`\`

## Step 4: Modify Elements
\`\`\`
pilot_set_fill({ nodeId: "1:23", color: "#FF5500" })
pilot_set_auto_layout({ nodeId: "1:23", mode: "VERTICAL" })
pilot_set_layout_child({ nodeId: "1:24", horizontalSizing: "FILL" })
\`\`\`

## Pro Tips
- Use \`pilot_batch\` to run multiple commands at once
- Reference previous results with \`$0.id\`, \`$1.id\`, etc.
- Use \`pilot_create_node_tree\` to create complex nested structures in one call
- Most modification tools support batch operations`,
  );

  registerPrompt(
    'design_system',
    'Create a basic design system structure',
    `# Design System Setup Guide

## 1. Color Styles
Create reusable color styles for consistency:

All style types use \`pilot_create_style\`, selected via \`styleType\`.

\`\`\`
// Primary colors
pilot_create_style({ styleType: "PAINT", name: "Primary/500", color: { r: 0.2, g: 0.4, b: 1, a: 1 } })
pilot_create_style({ styleType: "PAINT", name: "Primary/100", color: { r: 0.9, g: 0.95, b: 1, a: 1 } })

// Neutral colors
pilot_create_style({ styleType: "PAINT", name: "Neutral/900", color: { r: 0.1, g: 0.1, b: 0.1, a: 1 } })
pilot_create_style({ styleType: "PAINT", name: "Neutral/100", color: { r: 0.96, g: 0.96, b: 0.96, a: 1 } })
\`\`\`

## 2. Text Styles
\`\`\`
pilot_create_style({ styleType: "TEXT", name: "Heading/H1", fontFamily: "Inter", fontStyle: "Bold", fontSize: 32 })
pilot_create_style({ styleType: "TEXT", name: "Heading/H2", fontFamily: "Inter", fontStyle: "SemiBold", fontSize: 24 })
pilot_create_style({ styleType: "TEXT", name: "Body/Regular", fontFamily: "Inter", fontStyle: "Regular", fontSize: 16 })
pilot_create_style({ styleType: "TEXT", name: "Body/Small", fontFamily: "Inter", fontStyle: "Regular", fontSize: 14 })
\`\`\`

## 3. Effect Styles
\`\`\`
pilot_create_style({
  styleType: "EFFECT",
  name: "Shadow/Small",
  effects: [{ type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.1 }, offset: { x: 0, y: 2 }, radius: 4 }]
})
\`\`\`

## 4. Component Structure
- Create base components first
- Use variants for different states
- Name with clear hierarchy: "Button/Primary/Default"`,
  );

  registerPrompt(
    'auto_layout',
    'Master Auto Layout in Figma',
    `# Auto Layout Mastery

## Basic Setup
\`\`\`
pilot_set_auto_layout({
  nodeId: "1:23",
  mode: "VERTICAL",        // or "HORIZONTAL"
  padding: { top: 16, right: 16, bottom: 16, left: 16 },
  itemSpacing: 8,
  primaryAxisAlignItems: "CENTER",    // MIN, CENTER, MAX, SPACE_BETWEEN
  counterAxisAlignItems: "CENTER"     // MIN, CENTER, MAX, BASELINE
})
\`\`\`

## Sizing Modes

### Frame Sizing (Parent)
- \`primaryAxisSizingMode: "AUTO"\` → Hug contents
- \`primaryAxisSizingMode: "FIXED"\` → Fixed size

### Child Properties

\`pilot_set_layout_child\` handles sizing, min/max, align, and positioning.

**One group per call.** Mixing groups is rejected rather than silently ignored:

\`\`\`
// Sizing
pilot_set_layout_child({ nodeId: "1:24", horizontalSizing: "FILL" })
pilot_set_layout_child({ nodeId: "1:24", verticalSizing: "HUG" })

// Min/max constraints
pilot_set_layout_child({ nodeId: "1:24", minWidth: 100, maxWidth: 400, minHeight: 50 })

// Align
pilot_set_layout_child({ nodeId: "1:24", layoutAlign: "STRETCH" })

// Absolute positioning within auto layout
pilot_set_layout_child({ nodeId: "1:25", positioning: "ABSOLUTE" })
\`\`\`

\`\`\`
// ❌ Rejected — sizing and positioning are different groups
pilot_set_layout_child({ nodeId: "1:24", horizontalSizing: "FILL", positioning: "ABSOLUTE" })
// → Ambiguous parameters: positioning and sizing cannot be combined in one call.
\`\`\`

## Wrap Mode
\`\`\`
pilot_set_layout_wrap({
  nodeId: "1:23",
  wrap: "WRAP",
  counterAxisSpacing: 8
})
\`\`\``,
  );

  registerPrompt(
    'component_workflow',
    'Best practices for working with components',
    `# Component Workflow

## Creating Components

### From Scratch
\`\`\`
pilot_create_component({
  name: "Button/Primary",
  width: 120,
  height: 40
})
\`\`\`

### From Existing Node
\`\`\`
pilot_create_component_from_node({ nodeId: "1:23" })
\`\`\`

## Working with Instances

### Create Instance
\`\`\`
pilot_create_instance({
  componentKey: "abc123...",
  x: 100,
  y: 100
})
\`\`\`

### Modify Instance Properties
\`\`\`
pilot_set_component_properties({
  nodeId: "1:50",
  properties: {
    "Label": "Click me",
    "ShowIcon": true
  }
})
\`\`\`

### Swap Component
\`\`\`
pilot_swap_component({
  nodeId: "1:50",
  componentKey: "new-component-key"
})
\`\`\`

### Detach Instance
\`\`\`
pilot_detach_instance({ nodeId: "1:50" })
\`\`\`

### Reset Overrides
\`\`\`
pilot_reset_overrides({ nodeId: "1:50" })
\`\`\`

## Finding Components
\`\`\`
pilot_get_local_components()
pilot_find_nodes({ type: "COMPONENT" })
pilot_find_nodes({ type: "INSTANCE", name: "Button*" })
\`\`\``,
  );

  registerPrompt(
    'batch_operations',
    'Efficient batch operations for bulk changes',
    `# Batch Operations

## Using pilot_batch
Execute multiple commands with result references:

\`\`\`json
{
  "commands": [
    {
      "command": "create_frame",
      "params": { "name": "Card", "width": 300, "height": 200 }
    },
    {
      "command": "create_text",
      "params": { "parentId": "$0.id", "characters": "Title", "x": 16, "y": 16 }
    },
    {
      "command": "set_fill_color",
      "params": { "nodeId": "$0.id", "r": 1, "g": 1, "b": 1 }
    },
    {
      "command": "set_auto_layout",
      "params": { "nodeId": "$0.id", "mode": "VERTICAL", "itemSpacing": 8 }
    }
  ]
}
\`\`\`

## Reference Syntax
- \`$0\` → Result of first command
- \`$1.id\` → ID from second command's result
- \`$2.name\` → Name from third command's result

## Batch-Enabled Tools

These 18 tools accept an array of node IDs directly — often simpler than \`pilot_batch\`:

\`pilot_set_fill\` \`pilot_set_stroke\` \`pilot_set_corners\` \`pilot_set_effect\`
\`pilot_set_opacity\` \`pilot_set_rotation\` \`pilot_set_blend_mode\` \`pilot_set_visible\`
\`pilot_set_locked\` \`pilot_set_clips_content\` \`pilot_set_image_filters\`
\`pilot_set_auto_layout\` \`pilot_set_constraints\` \`pilot_set_layout_child\`
\`pilot_set_overflow\` \`pilot_set_text\` \`pilot_resize_node\` \`pilot_delete_node\`

\`\`\`
pilot_set_fill({ nodeId: ["1:10", "1:11", "1:12"], color: "#3366FF" })
\`\`\`

## Example: Style Multiple Nodes
\`\`\`json
{
  "commands": [
    { "command": "set_fill_color", "params": { "nodeId": "1:10", "r": 0.2, "g": 0.4, "b": 1 } },
    { "command": "set_fill_color", "params": { "nodeId": "1:11", "r": 0.2, "g": 0.4, "b": 1 } },
    { "command": "set_fill_color", "params": { "nodeId": "1:12", "r": 0.2, "g": 0.4, "b": 1 } }
  ]
}
\`\`\``,
  );

  registerPrompt(
    'prototyping',
    'Add prototype interactions and flows',
    `# Prototyping with Figma Pilot

## Reading Existing Interactions
\`\`\`
pilot_get_reactions({ nodeId: "1:23" })
\`\`\`

## Setting Interactions
\`\`\`
pilot_set_reactions({
  nodeId: "1:23",
  reactions: [
    {
      trigger: { type: "ON_CLICK" },
      action: {
        type: "NODE",
        destinationId: "2:45",
        navigation: "NAVIGATE",
        transition: {
          type: "DISSOLVE",
          duration: 0.3,
          easing: { type: "EASE_OUT" }
        }
      }
    }
  ]
})
\`\`\`

## Common Trigger Types
- \`ON_CLICK\` - Click/tap
- \`ON_HOVER\` - Mouse hover
- \`ON_PRESS\` - Mouse down
- \`ON_DRAG\` - Drag gesture
- \`AFTER_TIMEOUT\` - Auto-advance

## Common Action Types
- \`NODE\` - Navigate to frame
- \`BACK\` - Go back
- \`CLOSE\` - Close overlay
- \`URL\` - Open URL

## Transition Types
- \`DISSOLVE\` - Fade
- \`SMART_ANIMATE\` - Smart animate
- \`MOVE_IN\` / \`MOVE_OUT\` - Slide
- \`PUSH\` - Push
- \`SLIDE_IN\` / \`SLIDE_OUT\` - Slide

## Overflow Scrolling
\`\`\`
pilot_set_overflow({
  nodeId: "1:23",
  direction: "VERTICAL"  // NONE, HORIZONTAL, VERTICAL, BOTH
})
\`\`\``,
  );

  registerPrompt(
    'variables',
    'Work with Figma Variables for design tokens',
    `# Figma Variables Guide

## Reading Variables

### Get Local Variables
\`\`\`
pilot_get_local_variables()
pilot_get_local_variables({ type: "COLOR" })  // Filter by type: BOOLEAN, FLOAT, STRING, COLOR
\`\`\`

### Get Variable Collections
\`\`\`
pilot_get_variable_collections()
\`\`\`

### Get Library Variables
\`\`\`
pilot_get_library_variable_collections()
pilot_get_library_variables({ collectionKey: "abc123" })
\`\`\`

## Creating Variables

### Create Collection
\`\`\`
pilot_create_variable_collection({ name: "Tokens" })
\`\`\`

### Create Variable
\`\`\`
pilot_create_variable({
  name: "primary-color",
  collectionId: "VariableCollectionId:1:0",
  resolvedType: "COLOR"  // BOOLEAN, FLOAT, STRING, COLOR
})
\`\`\`

### Set Variable Value
\`\`\`
pilot_set_variable_value({
  variableId: "VariableID:1:0",
  modeId: "1:0",
  value: { r: 0.2, g: 0.4, b: 1, a: 1 }  // For COLOR type
})
\`\`\`

### Create Variable Alias
\`\`\`
pilot_create_variable_alias({ variableId: "VariableID:1:0" })
\`\`\`

## Binding Variables

One tool handles every binding target — select it with \`target\`:

### Bind to Fill
\`\`\`
pilot_bind_variable({
  target: "PAINT",
  nodeId: "1:23",
  variableId: "VariableID:1:0",
  fillIndex: 0
})
\`\`\`

### Bind to Node Property
\`\`\`
pilot_bind_variable({
  target: "PROPERTY",
  nodeId: "1:23",
  field: "opacity",  // opacity, visible, etc.
  variableId: "VariableID:1:0"
})
\`\`\`

### Bind to Effect
\`\`\`
pilot_bind_variable({
  target: "EFFECT",
  nodeId: "1:23",
  variableId: "VariableID:1:0",
  effectIndex: 0,
  field: "color"
})
\`\`\`

\`target\` also accepts \`LAYOUT_GRID\` (with \`gridIndex\`).

## Import from Library
\`\`\`
pilot_import_variable_by_key({ key: "abc123..." })
\`\`\``,
  );

  registerPrompt(
    'events',
    'Manage Figma plugin event subscriptions',
    `# Figma Events Guide

## Available Events
- \`selectionchange\` - When selection changes
- \`currentpagechange\` - When page switches
- \`documentchange\` - When document is modified
- \`stylechange\` - When styles change

## Subscribe to Events
\`\`\`
pilot_event({ action: "subscribe", eventType: "selectionchange" })
pilot_event({ action: "subscribe", eventType: "documentchange" })
\`\`\`

## Unsubscribe from Events
\`\`\`
pilot_event({ action: "unsubscribe", eventType: "selectionchange" })
\`\`\`

## Check Subscription Status
\`\`\`
pilot_get_event_subscriptions()
\`\`\`

## Event Data

### selectionchange
\`\`\`json
{
  "eventType": "selectionchange",
  "data": {
    "nodes": [
      { "id": "1:23", "name": "Frame", "type": "FRAME" }
    ]
  }
}
\`\`\`

### currentpagechange
\`\`\`json
{
  "eventType": "currentpagechange",
  "data": {
    "id": "0:1",
    "name": "Page 1"
  }
}
\`\`\`

### documentchange
\`\`\`json
{
  "eventType": "documentchange",
  "data": {
    "changes": [
      { "type": "CREATE", "id": "1:50" },
      { "type": "PROPERTY_CHANGE", "id": "1:23", "properties": ["fills"] }
    ]
  }
}
\`\`\`

### stylechange
\`\`\`json
{
  "eventType": "stylechange",
  "data": {
    "changes": [
      { "type": "STYLE_CREATE", "id": "S:abc123" }
    ]
  }
}
\`\`\`

Subscription flags control event messages sent to the plugin UI. The current UI does not forward these events to the WebSocket relay or expose MCP notifications.`,
  );

  registerPrompt(
    'images',
    'Work with images in Figma',
    `# Working with Images

## Create Image from Base64
\`\`\`
pilot_create_image({
  base64: "iVBORw0KGgoAAAANS...",
  name: "My Image",
  x: 100,
  y: 100,
  width: 200,
  height: 150,
  scaleMode: "FILL"  // FILL, FIT, CROP, TILE
})
\`\`\`

## Create Image from URL

Same tool — pass \`url\` instead of \`base64\`:

\`\`\`
pilot_create_image({
  url: "https://example.com/image.png",
  name: "Remote Image",
  x: 100,
  y: 100,
  scaleMode: "FIT"
})
\`\`\`

## Get Image Info
When a node has an image fill, the imageHash is returned:
\`\`\`
pilot_get_node({ nodeId: "1:23" })
// Returns: { fills: [{ type: "IMAGE", imageHash: "abc123..." }] }
\`\`\`

## Get Image by Hash
\`\`\`
pilot_get_image({ hash: "abc123..." })
// Returns: { hash, width, height }
\`\`\`

## Get Image Bytes
\`\`\`
pilot_get_image({ hash: "abc123...", includeBytes: true })
// Returns: { hash, base64, size }
\`\`\`

## Export Node as Image
\`\`\`
pilot_export_node({
  nodeId: "1:23",
  format: "PNG",  // PNG, JPG, SVG, PDF
  scale: 2
})
// Returns: { format, base64, size }
\`\`\``,
  );

  registerPrompt(
    'typography',
    'Master text and typography in Figma',
    `# Typography Guide

## List Available Fonts
\`\`\`
pilot_list_available_fonts()
// Returns: { count, fonts: [{ family, style }] }
\`\`\`

## Create Text
\`\`\`
pilot_create_text({
  characters: "Hello World",
  x: 100,
  y: 100,
  fontSize: 24,
  fontFamily: "Inter",
  fontStyle: "Bold"
})
\`\`\`

## Editing Text

All text properties go through a single tool. Set any combination in one call:

\`\`\`
pilot_set_text({
  nodeId: "1:23",
  characters: "New text content",
  fontSize: 18,
  fontFamily: "Inter",
  fontStyle: "Medium",
  color: "#333333"
})
\`\`\`

### Available properties

| Property | Values |
| --- | --- |
| \`characters\` | Text content |
| \`fontSize\` | Number (px) |
| \`fontFamily\` / \`fontStyle\` | e.g. \`"Inter"\` / \`"Bold"\` |
| \`fontWeight\` | 100-900 |
| \`color\` | \`"#333333"\` or \`{ r, g, b, a }\` |
| \`lineHeight\` + \`lineHeightUnit\` | Number + \`PIXELS\` / \`PERCENT\` / \`AUTO\` |
| \`letterSpacing\` + \`letterSpacingUnit\` | Number + \`PIXELS\` / \`PERCENT\` |
| \`textAlignHorizontal\` | \`LEFT\` / \`CENTER\` / \`RIGHT\` / \`JUSTIFIED\` |
| \`textAlignVertical\` | \`TOP\` / \`CENTER\` / \`BOTTOM\` |
| \`textDecoration\` | \`NONE\` / \`UNDERLINE\` / \`STRIKETHROUGH\` |
| \`textCase\` | \`ORIGINAL\` / \`UPPER\` / \`LOWER\` / \`TITLE\` / \`SMALL_CAPS\` |
| \`paragraphIndent\` / \`paragraphSpacing\` | Number (px) |

### Batch

\`nodeId\` accepts an array to apply the same properties to many nodes:

\`\`\`
pilot_set_text({ nodeId: ["1:23", "1:24"], textCase: "UPPER" })
\`\`\`

## Text Styles
\`\`\`
// Create
pilot_create_style({
  styleType: "TEXT",
  name: "Heading/H1",
  fontFamily: "Inter",
  fontStyle: "Bold",
  fontSize: 32
})

// Apply
pilot_apply_style({
  styleType: "TEXT",
  nodeId: "1:23",
  styleId: "S:abc123"
})
\`\`\``,
  );

  registerPrompt(
    'variants',
    'Create and manage component variants',
    `# Component Variants Guide

## Create Components for Variants
First, create multiple components with variant naming:
\`\`\`
// Using batch to create button variants
pilot_batch({
  commands: [
    { "command": "create_component", "params": { "name": "State=Default", "width": 100, "height": 40 } },
    { "command": "create_component", "params": { "name": "State=Hover", "width": 100, "height": 40, "y": 50 } },
    { "command": "create_component", "params": { "name": "State=Pressed", "width": 100, "height": 40, "y": 100 } }
  ]
})
\`\`\`

## Combine as Variants
\`\`\`
pilot_combine_as_variants({
  nodeIds: ["1:10", "1:11", "1:12"]  // Component IDs
})
// Returns: { id, name, key } of the new ComponentSet
\`\`\`

## Explore Library Component Variants
\`\`\`
pilot_get_component_set_variants({
  componentSetKey: "abc123..."
})
// Returns:
// {
//   componentSetId,
//   componentSetName,
//   variantGroupProperties,
//   count,
//   variants: [
//     { id, name, key, variantProperties: { "State": "Default" } }
//   ]
// }
\`\`\`

## Set Instance Variant
\`\`\`
pilot_set_component_properties({
  nodeId: "1:50",  // Instance ID
  properties: {
    "State": "Hover",
    "Size": "Large"
  }
})
\`\`\`

## Get Component Properties
\`\`\`
pilot_get_component_properties({ nodeId: "1:50" })
// For Instance: { properties: { "State": { value: "Default", type: "VARIANT" } } }
// For Component: { propertyDefinitions: { ... } }
\`\`\`

## Swap to Different Variant
\`\`\`
pilot_swap_component({
  nodeId: "1:50",
  componentKey: "variant-component-key"
})
\`\`\``,
  );

  registerPrompt(
    'node_tree',
    'Create complex nested structures with a single call',
    `# Creating Node Trees

## Overview
\`pilot_create_node_tree\` creates complex nested structures in a single call, returning all node IDs.

## Basic Example
\`\`\`json
{
  "tree": {
    "type": "FRAME",
    "name": "Card",
    "width": 300,
    "height": 200,
    "fills": [{ "type": "SOLID", "color": { "r": 1, "g": 1, "b": 1 } }],
    "cornerRadius": 8,
    "children": [
      {
        "type": "TEXT",
        "name": "Title",
        "characters": "Hello World",
        "fontSize": 24,
        "fontFamily": "Inter",
        "fontStyle": "Bold"
      }
    ]
  }
}
\`\`\`

## Supported Node Types
- \`FRAME\` - Container with optional auto layout
- \`RECTANGLE\` - Basic rectangle shape
- \`ELLIPSE\` - Ellipse/circle shape
- \`POLYGON\` - Polygon shape
- \`STAR\` - Star shape
- \`LINE\` - Line
- \`VECTOR\` - Vector path
- \`TEXT\` - Text node
- \`COMPONENT\` - Component

## Common Properties (All Nodes)
\`\`\`json
{
  "name": "Node Name",
  "x": 0,
  "y": 0,
  "width": 100,
  "height": 100,
  "visible": true,
  "locked": false,
  "opacity": 1,
  "rotation": 0
}
\`\`\`

## Style Properties
\`\`\`json
{
  "fills": [{ "type": "SOLID", "color": { "r": 1, "g": 0, "b": 0 } }],
  "strokes": [{ "type": "SOLID", "color": { "r": 0, "g": 0, "b": 0 } }],
  "strokeWeight": 1,
  "cornerRadius": 8
}
\`\`\`

## Text Properties
\`\`\`json
{
  "type": "TEXT",
  "characters": "Hello",
  "fontSize": 16,
  "fontFamily": "Inter",
  "fontStyle": "Regular",
  "textAlignHorizontal": "LEFT"
}
\`\`\`

## Auto Layout (FRAME/COMPONENT)
\`\`\`json
{
  "type": "FRAME",
  "layoutMode": "VERTICAL",
  "primaryAxisAlignItems": "CENTER",
  "counterAxisAlignItems": "CENTER",
  "itemSpacing": 8,
  "paddingTop": 16,
  "paddingRight": 16,
  "paddingBottom": 16,
  "paddingLeft": 16
}
\`\`\`

## Complete Card Example
\`\`\`json
{
  "tree": {
    "type": "FRAME",
    "name": "Card",
    "width": 320,
    "height": 180,
    "layoutMode": "VERTICAL",
    "paddingTop": 20,
    "paddingRight": 20,
    "paddingBottom": 20,
    "paddingLeft": 20,
    "itemSpacing": 12,
    "fills": [{ "type": "SOLID", "color": { "r": 1, "g": 1, "b": 1 } }],
    "cornerRadius": 12,
    "children": [
      {
        "type": "TEXT",
        "name": "Title",
        "characters": "Welcome",
        "fontSize": 24,
        "fontFamily": "Inter",
        "fontStyle": "Bold",
        "fills": [{ "type": "SOLID", "color": { "r": 0.1, "g": 0.1, "b": 0.1 } }]
      },
      {
        "type": "FRAME",
        "name": "Divider",
        "width": 280,
        "height": 1,
        "fills": [{ "type": "SOLID", "color": { "r": 0.9, "g": 0.9, "b": 0.9 } }]
      },
      {
        "type": "TEXT",
        "name": "Description",
        "characters": "Create complex layouts with a single API call.",
        "fontSize": 14,
        "fontFamily": "Inter",
        "fontStyle": "Regular",
        "fills": [{ "type": "SOLID", "color": { "r": 0.4, "g": 0.4, "b": 0.4 } }]
      }
    ]
  }
}
\`\`\`

## Response Structure
Returns node IDs in a tree structure:
\`\`\`json
{
  "id": "1:23",
  "name": "Card",
  "type": "FRAME",
  "children": [
    { "id": "1:24", "name": "Title", "type": "TEXT" },
    { "id": "1:25", "name": "Divider", "type": "FRAME" },
    { "id": "1:26", "name": "Description", "type": "TEXT" }
  ]
}
\`\`\`

## Append to Existing Node
\`\`\`json
{
  "tree": { ... },
  "parentId": "1:10"
}
\`\`\``,
  );

  registerPrompt(
    'utilities',
    'Helpful utility functions',
    `# Utility Functions

## Color Parsing

### Parse to RGB
\`\`\`
pilot_parse_color({ color: "#FF5500" })
pilot_parse_color({ color: "red" })
pilot_parse_color({ color: "rgb(255, 85, 0)" })
// Returns: { r: 1, g: 0.33, b: 0 }  (values 0-1)
\`\`\`

### Parse to RGBA
\`\`\`
pilot_parse_color({ color: "#FF550080", includeAlpha: true })
pilot_parse_color({ color: "rgba(255, 85, 0, 0.5)", includeAlpha: true })
// Returns: { r: 1, g: 0.33, b: 0, a: 0.5 }
\`\`\`

## Create Solid Paint
\`\`\`
pilot_create_solid_paint({
  color: "#FF5500",
  overrides: { opacity: 0.8 }
})
// Returns a SolidPaint object ready to use
\`\`\`

## Selection Colors
Get all colors used in current selection:
\`\`\`
pilot_get_selection_colors()
// Returns: { paints: [...], styles: [...] }
\`\`\`

## Style Ordering
Reorder styles in the styles panel:
\`\`\`
// Move style to beginning
pilot_move_style({
  styleType: "PAINT",
  targetStyleId: "S:abc123",
  referenceStyleId: null
})

// Move after another style
pilot_move_style({
  styleType: "PAINT",
  targetStyleId: "S:abc123",
  referenceStyleId: "S:def456"
})

// styleType also accepts: TEXT, EFFECT, GRID
\`\`\`

## Notify User
\`\`\`
pilot_notify({
  message: "Operation completed!",
  timeout: 3000,
  error: false
})
\`\`\``,
  );
}
