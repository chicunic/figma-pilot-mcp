# Figma Plugin API Notes

This guide covers the Plugin API patterns used by Figma Pilot.
Use the [official API reference](https://developers.figma.com/docs/plugins/api/figma/) for the complete API surface and the installed `@figma/plugin-typings` package for types.

## Code Map

| File                         | Responsibility                                       |
| ---------------------------- | ---------------------------------------------------- |
| `src/plugin/code.ts`         | Dispatch commands and register document events       |
| `src/plugin/creation.ts`     | Create nodes, images, and node trees                 |
| `src/plugin/modification.ts` | Edit nodes, styles, variables, and subscriptions     |
| `src/plugin/reading.ts`      | Inspect nodes, pages, components, and resources      |
| `src/plugin/shared.ts`       | Node lookup, serialization, fonts, and paint helpers |
| `src/plugin/ui.html`         | WebSocket connection, selection list, and clipboard  |
| `src/tools/`                 | MCP schemas and translation to plugin commands       |

## Runtime and Messages

The plugin main thread owns document access, while the UI iframe provides browser APIs such as WebSocket.
They communicate through `figma.ui.postMessage` and `parent.postMessage` ([Figma runtime guide](https://developers.figma.com/docs/plugins/how-plugins-run/)).

Commands follow this path:

```text
MCP tool → WebSocket relay → UI iframe → plugin handler
MCP tool ← WebSocket relay ← UI iframe ← plugin response
```

A plugin command contains a request ID, a command name, and parameters:

```json
{
  "id": "request-id",
  "command": "create_frame",
  "params": { "name": "Card", "width": 300, "height": 200 }
}
```

Handlers return their result to `code.ts`, which wraps it as `{ id, success, result, error }`.
Throw an `Error` for a failed operation; the dispatcher sends its message back to the caller.
Keep command names and result fields stable because batch references and MCP tools depend on them.

`pilot_batch` accepts plugin command names such as `create_frame`, rather than MCP tool names such as `pilot_create_shape`.
Its parameters must already use the plugin format; for example, `set_fill_color` takes numeric `r`, `g`, and `b` channels.
Commands run sequentially, and `$0.id` can reference an earlier result.
See the [batch guide](../README.md#chaining-commands) for reference syntax and failure behavior.

## Node Access

The manifest uses `documentAccess: "dynamic-page"`.
Use `getNodeByIdAsync` for lookup and `setCurrentPageAsync` to switch pages ([API reference](https://developers.figma.com/docs/plugins/api/figma/)).

Existing lookup helpers preserve consistent errors:

- `getSceneNode(id)` excludes document and page nodes.
- `getTextNode(id)` requires a text node.
- `getNode(id, property)` requires an operation-specific property.
- `getSceneNodes(ids)` resolves nodes in input order.

Check `node.type` or a supported property before using a node-specific operation.
TypeScript narrows most node unions after these checks; retain assertions where document children or readonly mixins require them.

```typescript
const node = await getTextNode(nodeId);
await loadTextFont(node);
node.characters = characters;
return { id: node.id, characters: node.characters };
```

`appendToParent` appends to a valid container when a parent ID is supplied.
An absent or invalid parent leaves the newly created node in its default location.
`createNodeFromDef` creates children sequentially, and `serializeCreatedTree` returns the resulting IDs and hierarchy.

## Text, Paints, and Layout

Load a font before changing text content or typography ([font loading](https://developers.figma.com/docs/plugins/api/properties/figma-loadfontasync/)).
`loadTextFont` loads the node's current font and rejects mixed fonts.
When changing the font family or style, load the replacement font before assigning it.

Use `createImagePaint` to share image hash, scale mode, and filter handling.
Gradient fill and stroke handlers share `createGradientPaint`.
When editing an existing paint, copy the fills array and replace the selected paint instead of modifying the returned object in place.

Preserve each handler's defaults and checks for omitted values.
An omitted value, `0`, `false`, and `null` can have different meanings in the Plugin API.
Auto layout changes can also affect child geometry, so preserve the order of property assignments and command execution.

## Manifest and Events

The current manifest enables the Figma editor, dynamic page access, team library access, and `ws://localhost:3846`.
FigJam handlers exist in the source, but the manifest currently enables only `figma`.
Changing the WebSocket port in the UI also requires the manifest's allowed domains to permit that address.
Review network permissions before using image URLs from other hosts.

The plugin registers `selectionchange`, `currentpagechange`, `stylechange`, and `documentchange` listeners.
It loads all pages before registering `documentchange`.
Subscription flags control event messages sent to the UI; the UI currently handles selection, file information, and command responses, so subscribed events do not reach the WebSocket relay.

## Adding a Tool

1. Add a handler to the appropriate plugin module and return a serializable result.
2. Add its MCP schema and command mapping under `src/tools/`.
3. Use `registerTool` for a single command; use `commandResolver` when parameter groups select different commands.
4. Reject competing parameter groups explicitly with `assertOneGroup`.
5. Set `supportsBatch` when a write can run independently for each node ID.
6. Update the README tool list and any relevant MCP prompt examples.
7. Run `bun run check` and `bun run build`, then reload the development plugin in Figma for document-level verification.

Read tools receive optional `fields` filtering through the registry.
`write-only` mode omits read tools when registering the server.
Use focused tests for dispatch, response shape, error handling, and command order when changing these paths.
