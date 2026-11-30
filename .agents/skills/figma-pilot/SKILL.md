---
name: figma-pilot
description: Read the local Figma Design selection, inspect or find layers, and edit, rename, or create nodes in Figma Desktop using the Figma Pilot CLI and relay.
---

# Figma Pilot

Run `figma-pilot` in a local shell that can reach the relay used by the Figma Desktop plugin. Use the channel shown in the plugin or the existing `FIGMA_PILOT_CHANNEL`. If a connection fails, check the channel, the relay started with `figma-pilot start --mode=ws`, and the plugin's connection status.

Prefer the smallest command that completes the task. Use `selection`, `find`, or `get` to locate layers. For large designs, use `children` to read one page of direct children at a time. Follow a branch by ID, and use `nextCursor` with the same parent ID and channel to continue a page sequence. Use a dedicated command for one operation across many nodes, `create tree` for nested nodes, and `batch` for dependent or repeatable steps. Check the subcommand's `--help` for flags. Check `create tree --schema` or `batch --schema` for JSON input. Both accept `--file -` for stdin.

## Parallel investigation

For a large design with independent branches, start the read-only subagents together when the host supports delegation. Give each one the same channel, explicit root IDs, and a specific question. Each subagent pages the relevant branch with `children`, uses `get --fields` for properties, and runs `links` on relevant nodes to identify shared components, styles, variables, and prototype destinations.

Ask each subagent to return its conclusions, key node IDs, dependency kind and ID pairs, and any missing coverage. Report `truncated` or `unresolved` results when they affect the answer. Wait for the independent findings, deduplicate shared dependencies by kind and ID, and assign follow-up lookups once. Subagents may prepare edit proposals or batch JSON. The main agent reconciles overlaps and issues same-file writes in dependency order.

## Edits and failures

For selection edits, preview when the command supports `--dry-run`. Use the successful preview entries' IDs as repeated `--id` flags on the same channel so execution targets the previewed nodes even if the selection changes.

Read the JSON and exit status together. A nonzero exit can include successful updates or earlier batch results. Issue writes to the same file in order. For `WRITE_OUTCOME_UNKNOWN`, use the observed state if available and read the affected nodes or search the canvas before deciding whether to retry. Resume only the steps that still need to run.
