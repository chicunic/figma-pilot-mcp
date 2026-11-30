import { type ParseArgsOptionDescriptor, parseArgs } from 'node:util';
import { z } from 'zod';
import { batchInput, batchJsonSchema, executeBatch, prepareBatch } from '../commands/batch.ts';
import {
  editNodes,
  findInput,
  findNodes,
  getNodeInput,
  inspectSelection,
  readNode,
  renameInput,
  targetInput,
  uniformCornersInput,
} from '../commands/canvas.ts';
import { listChildrenPage, prepareChildrenPage } from '../commands/children.ts';
import { linksInput, listNodeLinks } from '../commands/links.ts';
import { commandFailure } from '../commands/transport.ts';
import { createTree, nodeTreeInput } from '../commands/tree.ts';
import { MAX_CHILDREN_PAGE_SIZE } from '../types/children.ts';
import { MAX_NODE_LINKS, NODE_LINK_KINDS } from '../types/links.ts';
import { createError, ErrorCode } from '../utils/errors.ts';
import { connectWsClient, sendCommand, stopWsClient } from '../utils/ws-client.ts';

const readOptions = { fields: { type: 'string' } } as const;
const editOptions = {
  selection: { type: 'boolean' },
  id: { type: 'string', multiple: true },
  'dry-run': { type: 'boolean' },
} as const;
const fileOptions = { file: { type: 'string' }, schema: { type: 'boolean' } } as const;

const commands = {
  selection: {
    options: readOptions,
    help: `Read the current selection. Returns id, name, and type by default.
  --fields <csv>         Return the listed fields when available

Example: figma-pilot selection --fields id,name,width,height`,
  },
  find: {
    options: {
      ...readOptions,
      type: { type: 'string' },
      name: { type: 'string' },
      'parent-id': { type: 'string' },
      limit: { type: 'string' },
    },
    help: `Find nodes. Returns id, name, and type by default.
  --type <type>          Filter by Figma node type
  --name <pattern>       Match names, with * as a wildcard
  --parent-id <id>       Search within this node (default: current page)
  --limit <integer>      Limit the number of returned nodes (default: 20)
  --fields <csv>         Return the listed fields when available

Example: figma-pilot find --type FRAME --name 'Card*' --limit 20`,
  },
  get: {
    options: { ...readOptions, id: { type: 'string' } },
    help: `Read a node. --id <id> is required.
  --fields <csv>         Return the listed fields when available (default: all available fields)

Example: figma-pilot get --id 1:23 --fields id,name,width,height`,
  },
  children: {
    options: { id: { type: 'string' }, limit: { type: 'string' }, cursor: { type: 'string' } },
    help: `List the direct children of a node, topmost layer first. --id <id> is required.
  --limit <integer>      Page size, from 1 to ${MAX_CHILDREN_PAGE_SIZE} (default: ${MAX_CHILDREN_PAGE_SIZE})
  --cursor <token>       Continue with the nextCursor from the same node and channel

Example: figma-pilot children --id 1:23 --limit 20`,
  },
  links: {
    options: { id: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'string' } },
    help: `Read the direct dependencies of a node. --id <id> is required.
  --kind <kind>         Filter by ${NODE_LINK_KINDS.join(', ')}
  --limit <integer>    Limit results to 1–${MAX_NODE_LINKS} links (default ${MAX_NODE_LINKS})

Example: figma-pilot links --id 1:23 --kind component`,
  },
  'set corners': {
    options: { ...editOptions, radius: { type: 'string' } },
    help: `Set a uniform corner radius. Choose either --selection or one or more --id flags.
  --radius <number>     Set the radius in pixels (0 or greater)
  --dry-run             Read current and proposed values without editing the canvas

Examples:
  figma-pilot set corners --selection --radius 8 --dry-run
  figma-pilot set corners --id 1:23 --id 1:24 --radius 8`,
  },
  rename: {
    options: { ...editOptions, name: { type: 'string' } },
    help: `Rename nodes. Choose either --selection or one or more --id flags.
  --name <name>         Set the same name on all targets
  --dry-run             Read current and proposed names without editing the canvas

Example: figma-pilot rename --id 1:23 --id 1:24 --name 'Card' --dry-run`,
  },
  'create tree': {
    options: { ...fileOptions, details: { type: 'boolean' } },
    help: `Create a node tree from strict JSON.
  --file <path|->       Read { "tree": { ... }, "parentId": "..." } from a file or stdin
  --schema              Print the input JSON Schema
  --details             Include node names and types alongside IDs

Example: printf '%s' '{"tree":{"type":"FRAME","name":"Card"}}' | figma-pilot create tree --file -`,
  },
  batch: {
    options: { ...fileOptions, command: { type: 'string' } },
    help: `Run a batch from strict JSON. Steps stop on the first error by default.
  --file <path|->       Read the steps from a file or stdin
  --schema              Print the input JSON Schema
  --command <name>      With --schema, show the parameters for a plugin command when available

Example: figma-pilot batch --file changes.json`,
  },
} satisfies Record<string, { options: Record<string, ParseArgsOptionDescriptor>; help: string }>;

type Command = keyof typeof commands;
type Flags = Record<string, unknown>;
const fieldList = z.array(z.string().trim().min(1));
const positiveLimit = findInput.shape.limit.unwrap().int().positive();

function print(result: unknown): void {
  console.log(JSON.stringify(result));
}

function getTarget(flags: Flags) {
  if (Boolean(flags.selection) === Boolean(flags.id)) {
    throw createError(ErrorCode.INVALID_PARAMS, 'Choose either --selection or one or more --id flags.');
  }
  return targetInput.parse(flags.selection ? { selection: true } : { ids: flags.id });
}

async function readJson(flags: Flags): Promise<unknown> {
  const file = flags.file;
  if (typeof file !== 'string' || !file) throw new Error('Specify --file <path> or --file - to read JSON from stdin.');
  return JSON.parse(file === '-' ? await Bun.stdin.text() : await Bun.file(file).text());
}

function getFields(flags: Flags): string[] | undefined {
  return typeof flags.fields === 'string' ? fieldList.parse(flags.fields.split(',')) : undefined;
}

function numberFlag(value: unknown): number | undefined {
  return typeof value === 'string' && value.trim() ? Number(value) : undefined;
}

async function prepare(command: Command, flags: Flags, channel: string): Promise<(() => Promise<number>) | number> {
  switch (command) {
    case 'selection': {
      const fields = getFields(flags);
      return async () => {
        print(await inspectSelection(sendCommand, fields));
        return 0;
      };
    }
    case 'find': {
      const input = findInput.parse({
        type: flags.type,
        name: flags.name,
        parentId: flags['parent-id'],
        limit: flags.limit === undefined ? undefined : positiveLimit.parse(numberFlag(flags.limit)),
      });
      const fields = getFields(flags);
      return async () => {
        print(await findNodes(sendCommand, input, fields));
        return 0;
      };
    }
    case 'get': {
      const input = getNodeInput.parse({ nodeId: z.string().trim().min(1).parse(flags.id) });
      const fields = getFields(flags);
      return async () => {
        print(await readNode(sendCommand, input, fields));
        return 0;
      };
    }
    case 'children': {
      const limit = flags.limit === undefined ? undefined : (numberFlag(flags.limit) ?? NaN);
      const input = prepareChildrenPage({ nodeId: flags.id, limit, cursor: flags.cursor }, channel);
      return async () => {
        print(await listChildrenPage(sendCommand, input, channel));
        return 0;
      };
    }
    case 'links': {
      const limit = flags.limit === undefined ? undefined : (numberFlag(flags.limit) ?? NaN);
      const input = linksInput.parse({ nodeId: flags.id, kind: flags.kind, limit });
      return async () => {
        print(await listNodeLinks(sendCommand, input));
        return 0;
      };
    }
    case 'set corners':
    case 'rename': {
      const target = getTarget(flags);
      const edit =
        command === 'rename'
          ? { name: renameInput.shape.name.parse(flags.name) }
          : { radius: uniformCornersInput.shape.radius.parse(numberFlag(flags.radius)) };
      return async () => {
        const result = await editNodes(sendCommand, target, edit, Boolean(flags['dry-run']));
        print(result);
        return result.failed.length ? 1 : 0;
      };
    }
    case 'create tree': {
      const input = nodeTreeInput.parse(await readJson(flags));
      return async () => {
        print(await createTree(sendCommand, input, Boolean(flags.details)));
        return 0;
      };
    }
    case 'batch': {
      if (flags.command !== undefined) throw new Error('Use --command with --schema.');
      const batch = prepareBatch(batchInput.parse(await readJson(flags)));
      if (batch.errors.length) {
        print(await executeBatch(batch, sendCommand));
        return 2;
      }
      return async () => {
        const result = await executeBatch(batch, sendCommand);
        print(result);
        return result.success ? 0 : 1;
      };
    }
  }
}

export async function runCanvasCommand(entry: string, args: string[]): Promise<number> {
  let run: () => Promise<number>;
  let channel: string;
  try {
    let command = entry;
    if (entry === 'set' || entry === 'create') {
      const subcommand = args.shift() ?? '--help';
      if (subcommand === '--help' || subcommand === '-h') {
        console.log(`Usage: figma-pilot ${entry} ${entry === 'set' ? 'corners' : 'tree'} --help`);
        return 0;
      }
      command = `${entry} ${subcommand}`;
    }
    if (!Object.hasOwn(commands, command)) throw new Error(`Unknown canvas command: ${command}`);
    const name = command as Command;
    const { options, help } = commands[name];
    const { values } = parseArgs({
      args,
      options: { ...options, channel: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
    if (values.help) {
      console.log(`Usage: figma-pilot ${name} [options]\n\n${help}`);
      console.log('\nUse --channel <channel> or set FIGMA_PILOT_CHANNEL. The flag takes precedence.');
      return 0;
    }
    if ('schema' in values && values.schema) {
      const command = 'command' in values && typeof values.command === 'string' ? values.command : undefined;
      print(name === 'batch' ? batchJsonSchema(command) : z.toJSONSchema(nodeTreeInput, { io: 'input' }));
      return 0;
    }
    channel = (values.channel ?? process.env.FIGMA_PILOT_CHANNEL ?? '').trim();
    if (!channel)
      throw new Error('Specify --channel or set FIGMA_PILOT_CHANNEL to the channel shown in the Figma plugin.');
    const prepared = await prepare(name, values, channel);
    if (typeof prepared === 'number') return prepared;
    run = prepared;
  } catch (error) {
    const message =
      error instanceof z.ZodError ? z.prettifyError(error) : String(error instanceof Error ? error.message : error);
    print({ error: true, ...commandFailure(createError(ErrorCode.INVALID_PARAMS, message)) });
    return 2;
  }

  try {
    try {
      await connectWsClient({ channel, reconnect: false, quiet: true });
    } catch (error) {
      throw createError(ErrorCode.CONNECTION_FAILED, error instanceof Error ? error.message : String(error));
    }
    return await run();
  } catch (error) {
    print({ error: true, ...commandFailure(error) });
    return 1;
  } finally {
    stopWsClient();
  }
}
