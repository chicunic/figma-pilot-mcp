# figma-pilot-mcp

[![version](https://img.shields.io/badge/version-0.4.0-blue)](https://github.com/chicunic/figma-pilot-mcp)
[![license](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![runtime](https://img.shields.io/badge/runtime-bun-f472b6)](https://bun.sh/)

Read and edit the open Figma Design file from a local agent or shell. Figma Pilot includes a CLI, an agent Skill, a WebSocket relay, and a Figma Desktop plugin. The MCP server remains available for clients that use MCP tools.

![Figma Pilot creating and refining a card through MCP](docs/assets/demo.gif)

## Getting Started

1. Extract the release archive for your platform and put its `figma-pilot` executable on your `PATH`. To build the same archive from source, follow [Build from source](#build-from-source).
2. In [Figma Desktop](https://www.figma.com/downloads/), choose **Plugins** → **Development** → **Import plugin from manifest...** and select the archive's `plugin/manifest.json`.
3. For agent use, copy the archive's `.agents/skills/figma-pilot` directory into your project's `.agents/skills/`, or use your agent's Skill installation location. Keep the CLI, relay, plugin, and Skill from the same release.
4. Start the local relay.

   ```bash
   figma-pilot start --mode=ws
   ```

5. Open a Figma Design file, launch **Plugins** → **Development** → **Figma Pilot**, and click **Connect**.
6. Select a layer and run the following command with the channel shown in the plugin.

   ```bash
   export FIGMA_PILOT_CHANNEL=figma-pilot-abc123
   figma-pilot selection
   ```

The CLI connects directly to the relay. Pass `--channel` to override `FIGMA_PILOT_CHANNEL` for one command. The default port is `3846`. Use the same port in the relay, plugin, and CLI.

### Build from source

From a checkout, use the Bun version in `package.json` to build a release archive for the current OS and architecture.

```bash
bun install
bun run package:release
```

The archive is written to `dist/figma-pilot-<OS>-<arch>.tar.gz`. It contains the compiled `figma-pilot` executable, the prebuilt `plugin/` directory, and the matching Skill under `.agents/skills/`. The executable embeds Bun. For development, run `bun run build`, import `dist/plugin/manifest.json`, and use `bun run src/cli.ts <command>`.

## CLI Usage

```bash
figma-pilot selection --fields id,name,width,height
figma-pilot find --type FRAME --name 'Card*' --limit 20
figma-pilot get --id 1:23 --fields id,name,cornerRadius
figma-pilot children --id 1:23 --limit 20
figma-pilot links --id 1:23 --kind component
figma-pilot set corners --selection --radius 8 --dry-run
figma-pilot set corners --id 1:23 --id 1:24 --radius 8
figma-pilot rename --id 1:23 --id 1:24 --name 'Card' --dry-run
figma-pilot create tree --file tree.json
figma-pilot batch --file changes.json
```

Use `figma-pilot --help` or a subcommand's `--help` for flags. The `create tree --schema` and `batch --schema` commands print JSON Schema. With `batch --schema --command <name>`, view the parameter schema for a migrated plugin command. Both file commands accept `--file -` for stdin.

Canvas commands print one compact JSON object. A nonzero status can include completed writes or earlier batch results. A repeated `--id` targets the node IDs you confirmed in a preview. For per-node names, use `batch` with one `set_name` step per node.

`children` lists direct children with the topmost layer first. Each page contains up to 50 nodes with `id`, `name`, `type`, and `childCount`. Pass the returned `nextCursor` as `--cursor` with the same parent ID and channel. A `null` cursor marks the last page. If a layer edit invalidates the cursor, start again from the first page after `STALE_CURSOR`.

`links` reads one node's main component, applied styles, bound variables, and prototype destination IDs. The result lists each unique dependency with its kind and ID. Component links also include the component key. Use `--kind` to narrow the result and check `truncated` and `unresolved` before treating it as complete. For parallel investigation, give each subagent a branch ID and collect only the dependencies and findings needed for the decision.

`selection` and `find` default to `id`, `name`, and `type`. `find` returns `truncated: true` when more results match than the requested limit. `create tree` returns a hierarchy of IDs and accepts `--details` to include names and types. Save the following as `tree.json` to try it.

```json
{
  "tree": {
    "type": "FRAME",
    "name": "Card",
    "children": [{ "type": "TEXT", "name": "Title", "characters": "Hello" }]
  }
}
```

When a write reports `WRITE_OUTCOME_UNKNOWN`, inspect any `observed` data and read the affected nodes or search the canvas before retrying. A write can finish in Figma after its response times out.

### Chaining commands

`figma-pilot batch` and `pilot_batch` accept the same steps and let later steps reference earlier results with `$N`.

```json
{
  "commands": [
    {
      "command": "create_frame",
      "params": { "name": "Card", "width": 300, "height": 200 }
    },
    {
      "command": "create_text",
      "params": { "parentId": "$0.id", "characters": "Title" }
    },
    {
      "command": "set_auto_layout",
      "params": { "nodeId": "$0.id", "mode": "VERTICAL" }
    }
  ]
}
```

`$0.id` resolves to the `id` field of the first command's result. Dot paths may also index arrays: `$0.children.0.id`.

A reference must be the entire value. `"prefix-$0.id"` is left as a literal string, and `"$0.id-suffix"` is an error — the trailing text is read as part of the property name.

Before execution, the batch checks all command names, forward references, and parameters with known schemas. A preflight failure dispatches no steps. At execution time, the batch stops on the first error by default. With `stopOnError: false`, later steps still run and failures occupy a `null` slot in `results`. The `executed` count includes failed execution steps. The MCP tool sets `isError` when the batch fails.

The plugin runs writes in order across clients connected to the same channel. Independent reads can overlap. A batch dispatches its steps in sequence, and another client can send work between those steps.

### Trimming responses

Read tools accept a `fields` array to cut response size — useful when a node has more properties than you need:

```jsonc
{ "nodeId": "1:23", "fields": ["id", "name", "width", "height"] }
```

## MCP Setup

Use these settings for agents that connect via MCP. Run the Figma Desktop plugin and use `pilot_connect` with the displayed channel.

### Mode 1: All-in-one

```mermaid
graph LR
  A[AI Agent] <--stdio--> B[MCP + WS Server] <--ws--> C[Figma Plugin]
```

```jsonc
{
  "mcpServers": {
    "figma-pilot": {
      "command": "figma-pilot",
      "args": ["start"],
    },
  },
}
```

### Mode 2: Separate WS + MCP (multi-agent)

```mermaid
graph LR
  A[AI Agent A] <--stdio--> C[MCP only]
  B[AI Agent B] <--stdio--> D[MCP only]
  C <--ws--> E[WS Server]
  D <--ws--> E
  E <--ws--> F[Figma Plugin]
```

1. **Start the WebSocket server**:

   ```bash
   figma-pilot start --mode=ws
   ```

2. **Configure AI agents**:

   ```jsonc
   {
     "mcpServers": {
       "figma-pilot": {
         "command": "figma-pilot",
         "args": ["start", "--mode=mcp"],
       },
     },
   }
   ```

## Reference

### Mode Summary

| Mode  | CLI          | MCP | WS Server | WS Client | Use Case                |
| ----- | ------------ | --- | --------- | --------- | ----------------------- |
| `all` | `--mode=all` | Yes | Yes       | No        | Single-agent            |
| `mcp` | `--mode=mcp` | Yes | No        | Yes       | Multi-agent / remote WS |
| `ws`  | `--mode=ws`  | No  | Yes       | No        | Standalone relay        |

### Configuration

| Variable                | Default      | Description                                               |
| ----------------------- | ------------ | --------------------------------------------------------- |
| `FIGMA_PILOT_CHANNEL`   |              | Plugin channel for canvas commands                        |
| `FIGMA_WS_PORT`         | `3846`       | WebSocket port                                            |
| `FIGMA_WS_HOST`         | `localhost`  | WebSocket host                                            |
| `FIGMA_REQUEST_TIMEOUT` | `30000`      | Request timeout (ms)                                      |
| `FIGMA_PILOT_MODE`      | `read-write` | Tool mode: `read-write` / `write-only` (omits read tools) |
| `FIGMA_RUN_MODE`        | `all`        | Run mode: `all` / `mcp` / `ws`                            |

## Troubleshooting

Run `bun run src/cli.ts doctor` from a source checkout to check Bun, the local plugin build, and port availability.

| Symptom                                            | Cause and fix                                                                                                               |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Not connected to Figma. Use pilot_connect first.` | The server is running but no channel is joined. Run the plugin and call `pilot_connect` with its channel name.              |
| `No Figma plugin connected to this channel.`       | The plugin is disconnected or the channel name does not match. Connect the plugin and copy the current channel from its UI. |
| `Port 3846 is already in use.`                     | Another instance is running, or a previous one did not exit. Stop it, or set `FIGMA_WS_PORT`.                               |
| `Figma plugin disconnected.`                       | The plugin was closed or Figma crashed mid-command. Re-open the plugin and reconnect.                                       |
| Agent has no read tools                            | `FIGMA_PILOT_MODE` is set to `write-only`. Unset it, or set it to `read-write`.                                             |
| Plugin missing in Figma                            | Import the manifest from the release archive or the local `dist/plugin/` build.                                             |
| `figma-pilot requires the Bun runtime`             | You ran it under Node.js. Install Bun and use `bunx --package figma-pilot-mcp figma-pilot`, not `npx`.                      |
| Commands time out after 30s                        | The document may be very large. Raise `FIGMA_REQUEST_TIMEOUT`, or narrow the operation to fewer nodes.                      |

## Available Tools

### Connection

| Tool               | Description                                                              |
| ------------------ | ------------------------------------------------------------------------ |
| `pilot_connect`    | Connect to Figma plugin via WebSocket. Required before other operations. |
| `pilot_disconnect` | Disconnect from Figma plugin.                                            |
| `pilot_status`     | Get WebSocket connection status.                                         |

### Creation

| Tool                               | Description                                               |
| ---------------------------------- | --------------------------------------------------------- |
| `pilot_create_shape`               | Create shape: frame/rect/ellipse/polygon/star/line/vector |
| `pilot_create_text`                | Create a text layer with content, font, and size          |
| `pilot_create_component`           | Create a new empty component                              |
| `pilot_create_component_from_node` | Convert an existing node into a reusable component        |
| `pilot_create_instance`            | Create / place an instance of a component                 |
| `pilot_create_page`                | Create a new page in the document                         |
| `pilot_create_section`             | Create a section container                                |
| `pilot_create_slice`               | Create export slice                                       |
| `pilot_create_from_svg`            | Import / create a node from an SVG string                 |
| `pilot_create_image`               | Create image from base64 or URL                           |
| `pilot_create_table`               | Create table (FigJam)                                     |
| `pilot_create_sticky`              | Create FigJam sticky note                                 |
| `pilot_create_connector`           | Create FigJam connector between nodes                     |
| `pilot_create_shape_with_text`     | Create FigJam shape with text                             |
| `pilot_create_node_tree`           | Create nested node tree in one call                       |

### Text

| Tool             | Description                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pilot_set_text` | Edit text: content, font family/size/weight, color, line height, letter spacing, alignment, case, and decoration [BATCH] |

### Modification

| Tool                      | Description                                                                |
| ------------------------- | -------------------------------------------------------------------------- |
| `pilot_set_fill`          | Set fill / background color of a node: solid color or gradient [BATCH]     |
| `pilot_set_stroke`        | Set stroke / border color and weight: solid color or gradient [BATCH]      |
| `pilot_set_corners`       | Set corner radius / rounded corners (uniform or per-corner) [BATCH]        |
| `pilot_move_node`         | Move node to position                                                      |
| `pilot_resize_node`       | Resize node [BATCH]                                                        |
| `pilot_set_rotation`      | Rotate a node (degrees) [BATCH]                                            |
| `pilot_set_opacity`       | Set opacity / transparency (0-1) [BATCH]                                   |
| `pilot_set_blend_mode`    | Set blend mode (multiply, overlay, screen, etc.) [BATCH]                   |
| `pilot_set_visible`       | Show or hide a node (visibility) [BATCH]                                   |
| `pilot_set_locked`        | Lock or unlock a node against editing [BATCH]                              |
| `pilot_set_name`          | Rename a node (set layer name)                                             |
| `pilot_set_effect`        | Add drop shadow or blur effect, or clear all effects [BATCH]               |
| `pilot_set_auto_layout`   | Set auto layout on a frame: direction, spacing, padding, alignment [BATCH] |
| `pilot_set_constraints`   | Set resize constraints / pinning relative to parent [BATCH]                |
| `pilot_delete_node`       | Delete / remove a node from the document [BATCH]                           |
| `pilot_clone_node`        | Clone / duplicate a node                                                   |
| `pilot_group_nodes`       | Group multiple nodes into a group                                          |
| `pilot_ungroup_node`      | Ungroup a group, releasing its children                                    |
| `pilot_flatten_nodes`     | Flatten to single vector                                                   |
| `pilot_boolean`           | Boolean operation on nodes                                                 |
| `pilot_set_current_page`  | Set current page                                                           |
| `pilot_set_viewport`      | Set viewport center/zoom                                                   |
| `pilot_scroll_to_node`    | Scroll and zoom the viewport to show a node                                |
| `pilot_set_selection`     | Select nodes on the canvas (set current selection)                         |
| `pilot_notify`            | Show notification                                                          |
| `pilot_set_image_fill`    | Set image fill on node (by hash, base64, or URL)                           |
| `pilot_set_image_filters` | Set filters on existing IMAGE fill [BATCH]                                 |

### Layout

| Tool                      | Description                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pilot_set_layout_child`  | Set auto layout child behavior: fill/hug sizing, min/max size, align, or absolute positioning. One group per call [BATCH] |
| `pilot_set_layout_wrap`   | Set layout wrap mode                                                                                                      |
| `pilot_set_clips_content` | Set frame clips content [BATCH]                                                                                           |
| `pilot_set_overflow`      | Set overflow direction [BATCH]                                                                                            |
| `pilot_set_guides`        | Set guides on frame/page                                                                                                  |

### Node Hierarchy

| Tool               | Description                           |
| ------------------ | ------------------------------------- |
| `pilot_move_child` | Append/insert/reorder child in parent |

### Instance Operations

| Tool                    | Description                          |
| ----------------------- | ------------------------------------ |
| `pilot_detach_instance` | Detach instance from component       |
| `pilot_reset_overrides` | Reset instance overrides             |
| `pilot_swap_component`  | Swap instance to different component |

### Styles

| Tool                 | Description                         |
| -------------------- | ----------------------------------- |
| `pilot_create_style` | Create paint/text/effect/grid style |
| `pilot_apply_style`  | Apply style to node                 |
| `pilot_move_style`   | Reorder style in list               |

### Variables & Properties

| Tool                               | Description                                 |
| ---------------------------------- | ------------------------------------------- |
| `pilot_create_variable_collection` | Create variable collection                  |
| `pilot_create_variable`            | Create variable                             |
| `pilot_set_variable_value`         | Set variable value for mode                 |
| `pilot_create_variable_alias`      | Create variable alias                       |
| `pilot_bind_variable`              | Bind variable to property/paint/effect/grid |
| `pilot_set_component_properties`   | Set instance properties                     |

### Team Library

| Tool                           | Description                                  |
| ------------------------------ | -------------------------------------------- |
| `pilot_import_library`         | Import component/style/variable from library |
| `pilot_import_style_by_key`    | Import style by key                          |
| `pilot_import_variable_by_key` | Import variable by key                       |

### Export & Prototype

| Tool                        | Description             |
| --------------------------- | ----------------------- |
| `pilot_set_export_settings` | Set export settings     |
| `pilot_set_reactions`       | Set prototype reactions |

### Reading

| Tool                                     | Description                                                       |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `pilot_get_node`                         | Read a node: geometry, styles, fills, text, and layout properties |
| `pilot_get_selection`                    | Get the nodes currently selected on the canvas                    |
| `pilot_find_nodes`                       | Search / find nodes by type or name pattern (supports wildcards)  |
| `pilot_get_children`                     | List direct children of a node (traverse the layer tree)          |
| `pilot_get_top_frame`                    | Get top-level frame containing node                               |
| `pilot_get_current_page`                 | Get current page info                                             |
| `pilot_get_pages`                        | List all pages in the document                                    |
| `pilot_get_local_styles`                 | List local paint, text, effect, and grid styles                   |
| `pilot_get_local_components`             | List local components in the file                                 |
| `pilot_get_local_variables`              | Get local variables                                               |
| `pilot_get_variable_collections`         | Get variable collections                                          |
| `pilot_get_viewport`                     | Get viewport center and zoom level                                |
| `pilot_export_node`                      | Export / render a node as a PNG, JPG, SVG, or PDF image           |
| `pilot_get_component_properties`         | Get component/instance properties                                 |
| `pilot_get_export_settings`              | Get export settings of node                                       |
| `pilot_get_reactions`                    | Get prototype reactions of node                                   |
| `pilot_get_library_variable_collections` | Get library variable collections                                  |
| `pilot_get_library_variables`            | Get library variables by collection                               |
| `pilot_get_component_set_variants`       | Get variants of library component set                             |
| `pilot_get_image`                        | Get image info/bytes by hash                                      |
| `pilot_list_available_fonts`             | List available font families and styles (searchable)              |
| `pilot_get_selection_colors`             | Get all colors used in the current selection                      |
| `pilot_parse_color`                      | Parse color string to RGB/RGBA                                    |
| `pilot_get_event_subscriptions`          | Get event subscription status                                     |

### Events & Utilities

| Tool                        | Description                     |
| --------------------------- | ------------------------------- |
| `pilot_event`               | Subscribe/unsubscribe to events |
| `pilot_create_solid_paint`  | Create solid paint object       |
| `pilot_combine_as_variants` | Combine components as variants  |

### Batch

| Tool          | Description                                                                               |
| ------------- | ----------------------------------------------------------------------------------------- |
| `pilot_batch` | Execute multiple commands in sequence. Use $N to reference previous result (e.g., $0.id). |

## Development

```bash
bun install --frozen-lockfile
bun run check
bun run build
```

`check` runs TypeScript checks for the server and plugin, Biome, and tests.
The TypeScript dependency uses `npm:@typescript/typescript6@^6.0.2`, and checks invoke `tsc6` to stay on TypeScript 6.
The build uses the installed esbuild dependency and writes `dist/plugin`; reload the development plugin after rebuilding.

Use `bun run dev` for the server, or `bun run dev:ws` and `bun run dev:mcp` for separate relay and MCP processes.
The [plugin implementation notes](docs/figma-plugin-api.md) describe the message flow, API helpers, and how to add a tool.
The manifest currently enables the Figma editor; FigJam commands require an appropriate editor configuration.

## License

MIT
