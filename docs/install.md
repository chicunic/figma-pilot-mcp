# Install Figma Pilot on macOS

Install the Figma Pilot executable and import its plugin once. Then choose [Claude Desktop](#claude-desktop), [Claude Code](#claude-code), or [Codex](#codex). For the terminal workflow, use [CLI and Skills](#cli-and-skills).

## 1. Install the executable

Install [Figma Desktop](https://www.figma.com/downloads/). Put your `figma-pilot-*.tar.gz` archive in Downloads. Check [GitHub Releases](https://github.com/chicunic/figma-pilot-mcp/releases) for a prebuilt package, or [build an archive from source](#build-from-source).

Open Terminal and run the following. The filename shown is for Apple silicon. Use your archive's filename if it differs.

```bash
mkdir -p "$HOME/Applications/Figma Pilot"
tar -xzf "$HOME/Downloads/figma-pilot-Darwin-arm64.tar.gz" -C "$HOME/Applications/Figma Pilot"
"$HOME/Applications/Figma Pilot/figma-pilot" --version
```

The last command prints the installed version. The prebuilt executable includes its runtime, so you can run Figma Pilot without installing Bun, Node.js, or Python. Keep the executable and its `plugin` folder in this location so the apps can find them later.

## 2. Import and configure the Figma plugin

1. Open the Design file you want to work on in Figma Desktop. In the Figma menu, choose **Plugins → Development → Import plugin from manifest…**.
2. In the file picker, press **⌘⇧G**, paste `~/Applications/Figma Pilot/plugin`, and press **Return**. Select `manifest.json` and click **Open**.
3. Choose **Plugins → Development → Figma Pilot**. Leave the **Port** at `3846` and keep the panel open. Set up your client below before clicking **Connect**.

To verify a connection, click **Connect** in Figma Pilot and wait for **Connected**. Select a layer on the canvas, then click **Copy** next to the channel in the panel. The channel tells Figma Pilot which open design to use. Replace `figma-pilot-abc123` in the examples with the channel you copied.

## 3. Set up your client

### Claude Desktop

1. Install [Claude Desktop](https://claude.ai/download). In its macOS menu, open **Claude → Settings → Developer → Edit Config**. This opens `~/Library/Application Support/Claude/claude_desktop_config.json`. [Local MCP setup for Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
2. Copy the configuration below. If the file already has an `mcpServers` object, add the `figma-pilot` entry inside it and keep the other entries. Replace `YOUR_NAME` with your macOS home folder name. To get the full path, run `printf '%s\n' "$HOME/Applications/Figma Pilot/figma-pilot"` in Terminal.

   ```json
   {
     "mcpServers": {
       "figma-pilot": {
         "command": "/Users/YOUR_NAME/Applications/Figma Pilot/figma-pilot",
         "args": ["start"]
       }
     }
   }
   ```

3. Save the file, quit Claude with **⌘Q**, and reopen it. Claude starts the relay automatically when it launches the MCP server.
4. Click **Connect** in the Figma plugin, then [verify the MCP setup](#verify-mcp).

### Claude Code

If the `claude` command is missing, use the official installer below, then open a new Terminal window and run `claude` to sign in. [Claude Code setup](https://code.claude.com/docs/en/setup)

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

Register Figma Pilot and check that it appears in the list.

```bash
claude mcp add --transport stdio --scope user figma-pilot -- "$HOME/Applications/Figma Pilot/figma-pilot" start
claude mcp list
```

`--transport stdio` lets Claude launch Figma Pilot as a local process. `--scope user` makes the server available across your projects on this Mac. Use `--scope local` to keep it private to the current project, or `--scope project` to save it in the project's `.mcp.json`. A shared project entry needs an executable path that works for everyone using it. [Claude Code MCP scopes and flags](https://code.claude.com/docs/en/mcp)

Start a Claude Code session, open `/mcp` to check its status, then click **Connect** in the Figma plugin and [verify the MCP setup](#verify-mcp). For the Skill workflow, see [CLI and Skills](#cli-and-skills).

### Codex

Choose either the desktop settings or the CLI command below.

**ChatGPT desktop app.** Install the [ChatGPT desktop app](https://chatgpt.com/download/), then open **Settings → MCP servers → Add server**. Choose **STDIO**, name the server `figma-pilot`, enter the full executable path under **Command**, and add `start` as a single argument. Save, select **Restart**, and open `/mcp` in a local chat to see your servers. The app and Codex CLI share MCP settings when they run on the same Codex host. [Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

**Codex CLI.** If `codex` is missing, install it with the command below. Then open a new Terminal window and run `codex` to sign in. [Codex CLI setup](https://learn.chatgpt.com/docs/codex/cli)

```bash
curl -fsSL https://chatgpt.com/codex/install.sh | sh
```

Register Figma Pilot and check the list.

```bash
codex mcp add figma-pilot -- "$HOME/Applications/Figma Pilot/figma-pilot" start
codex mcp list
```

By default, this command updates Codex's user configuration at `~/.codex/config.toml`. If you prefer to edit it directly, add the following section and replace `YOUR_NAME` in the path.

```toml
[mcp_servers.figma-pilot]
command = "/Users/YOUR_NAME/Applications/Figma Pilot/figma-pilot"
args = ["start"]
```

Start a local Codex session, click **Connect** in the Figma plugin, and [verify the MCP setup](#verify-mcp). For Codex's CLI and Skill workflow, see [CLI and Skills](#cli-and-skills). Figma Pilot needs a client running on the same Mac as Figma Desktop to reach the local plugin.

### Verify MCP

In Figma, confirm that the plugin shows **Connected** and select one layer. In your client, ask “Use Figma Pilot to connect to `figma-pilot-abc123` and tell me the name of the selected layer.” The agent should call `pilot_connect` with your channel and `pilot_get_selection` to read it.

In the registration commands, `figma-pilot` is the name displayed in the client. `--` ends the client's own options. Everything after it is the program to launch and its arguments. Here the executable receives one argument, `start`. The WebSocket port is used between Figma Pilot and the Figma plugin.

## CLI and Skills

For terminal use without an MCP client, start the relay in Terminal and leave that window open. If an MCP client already started the relay, use that one.

```bash
"$HOME/Applications/Figma Pilot/figma-pilot" start --mode=ws
```

Click **Connect** in the plugin. Select one layer and run the following in a second Terminal window. Replace the example channel with yours. The JSON response should include the layer's `id`, `name`, and `type`.

```bash
"$HOME/Applications/Figma Pilot/figma-pilot" selection --channel figma-pilot-abc123
```

Install the bundled Skill when you want Claude Code or Codex to choose CLI commands for you. From your working project's root folder, run the pair for your client.

```bash
# Claude Code
mkdir -p .claude/skills
cp -R "$HOME/Applications/Figma Pilot/.agents/skills/figma-pilot" .claude/skills/

# Codex
mkdir -p .agents/skills
cp -R "$HOME/Applications/Figma Pilot/.agents/skills/figma-pilot" .agents/skills/
```

For all of your projects, replace the destination in both commands with `"$HOME/.claude/skills"` for Claude Code or `"$HOME/.agents/skills"` for Codex. The chosen skills folder should now contain `figma-pilot/SKILL.md`. [Claude Code Skill locations](https://code.claude.com/docs/en/skills#choose-where-skills-load) · [Codex Skill locations](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

1. Start a session in the project. In Claude Code, type `/figma-pilot`. In Codex CLI, use `/skills` or `$figma-pilot`. In the ChatGPT desktop app, select the Skill from the `@` menu in a local session.
2. Ask the agent to read the current Figma selection with the Skill. Give it the current channel and the executable path printed by `printf '%s\n' "$HOME/Applications/Figma Pilot/figma-pilot"`.

The Skill teaches the agent how to use the CLI. The Claude Desktop MCP setup above works on its own. To use `figma-pilot` by name in a Terminal window, run `export PATH="$HOME/Applications/Figma Pilot:$PATH"` in that window. [More CLI examples](../README.md#cli-usage)

## Parameters and connection settings

| Launch command                 | When to use it                                                                                                                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `start` or `start --mode=auto` | Default for MCP clients. The first client starts a relay and the others share it. The managed relay releases its port about 10 seconds after the last MCP session and active CLI command leave. An open plugin reconnects when the relay starts again. |
| `start --mode=ws`              | Start only the relay in Terminal for CLI and Skill use. Press **Ctrl+C** in that window to stop it.                                                                                                                                                    |
| `start --mode=mcp`             | Start the MCP server and connect it to a relay you already run.                                                                                                                                                                                        |
| `start --mode=all`             | Run the MCP server and relay together in one process for a single client. That process owns the port until it exits.                                                                                                                                   |

| Variable                | Default      | What it controls                                                                                  |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `FIGMA_WS_PORT`         | `3846`       | Relay port. Set the same number in the plugin's **Port** field and in each Figma Pilot client.    |
| `FIGMA_WS_HOST`         | `localhost`  | Host that the CLI and MCP process connect to. Local automatic relay startup uses a loopback host. |
| `FIGMA_RUN_MODE`        | `auto`       | Default launch mode. An explicit `--mode=…` takes precedence.                                     |
| `FIGMA_PILOT_CHANNEL`   |              | Default channel for CLI canvas commands. MCP sessions choose the channel with `pilot_connect`.    |
| `FIGMA_REQUEST_TIMEOUT` | `30000`      | How long a canvas command waits for a reply, in milliseconds.                                     |
| `FIGMA_PILOT_MODE`      | `read-write` | MCP tool mode. `write-only` omits read tools.                                                     |

For a custom port, set the variable in the client that starts the relay. In Claude Desktop, add `"env": { "FIGMA_WS_PORT": "3856" }` to the `figma-pilot` entry beside `command` and `args`. In Claude Code or Codex, put `--env FIGMA_WS_PORT=3856` before `--` in the server registration command. For CLI use, run `export FIGMA_WS_PORT=3856` in the relay and CLI Terminal windows. In Figma, disconnect before changing **Port**, then reconnect.

| CLI flag                      | What it does                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `--channel <channel>`         | Selects the document channel for this command. It overrides `FIGMA_PILOT_CHANNEL`.                           |
| `--fields id,name,type`       | Selects which properties to return for supported reads.                                                      |
| `--selection` or `--id <id>`  | Targets the current selection or a specific node for supported edits. Repeat `--id` to target several nodes. |
| `--dry-run`                   | Previews a supported edit, such as `set corners`, without writing to Figma.                                  |
| `--file <path>` or `--file -` | Reads JSON from a file or standard input for `create tree` and `batch`.                                      |
| `--help` or `--schema`        | Shows available flags, or the JSON Schema on commands that accept it.                                        |

## Troubleshooting

- **Plugin is missing from Figma.** Open a Design file and import `plugin/manifest.json` from the extracted archive. A source build puts it at `dist/plugin/manifest.json`.
- **Figma Pilot is missing from Claude Desktop.** Check the absolute executable path and restart Claude with **⌘Q**. The log is `~/Library/Logs/Claude/mcp-server-figma-pilot.log`.
- **The plugin shows `Waiting for relay…`.** Open an MCP client or run `start --mode=ws` for CLI use. The panel reconnects when the relay is available.
- **The relay cannot start on port `3846`.** Use `start` to share an existing Figma Pilot relay. If a different service uses the port, change `FIGMA_WS_PORT` and the plugin's **Port** together.
- **`Not connected to Figma` or `No Figma plugin connected to this channel`.** Check that the plugin shows **Connected**. Copy its channel again and use it with `pilot_connect` or `--channel`.
- **A command times out.** Read fewer nodes or increase `FIGMA_REQUEST_TIMEOUT`. For an uncertain write, read the affected nodes before retrying.

From a source checkout, run `bun run src/cli.ts doctor` to check Bun, the local plugin build, and whether the port is free.

## Update an existing installation

Quit your MCP clients, close the Figma Pilot panel, and stop the relay if you started it in Terminal. Extract the new archive into the same installation folder to update the executable and plugin together. Reopen your client and plugin. If you installed the Skill, copy the updated Skill to the same location.

## Build from source

On the GitHub project page, choose **Code → Download ZIP** and unzip it, or use your existing source checkout. Install the [Bun](https://bun.com/docs/installation) version listed in `package.json`. Open Terminal in the folder containing `package.json` and run the following.

```bash
bun install --frozen-lockfile
bun run package:release
```

Copy the resulting `dist/figma-pilot-<OS>-<arch>.tar.gz` to Downloads and return to [step 1](#1-install-the-executable). For development from the source checkout, run `bun run build`, import `dist/plugin/manifest.json`, and use `bun run src/cli.ts <command>`.
