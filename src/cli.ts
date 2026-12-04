#!/usr/bin/env bun
import packageJson from '../package.json';

const VERSION = packageJson.version;

const HELP = `
  figma-pilot — Read and edit Figma through the local relay

  Usage:
    figma-pilot <command> [options]

  Commands:
    init       Install dependencies and build the plugin
    build      Build the Figma plugin
    start      Start the server (--mode=auto|all|mcp|ws, default: auto)
    doctor     Run diagnostics checks
    selection  Read selected nodes from the running relay
    find       Find nodes by type, name, or parent
    get        Read a node by ID
    children   List direct children with pagination
    links      Read a node's direct dependencies
    set        Edit node properties (set corners --help)
    rename     Rename selected nodes or nodes by ID
    create     Create nodes (create tree --help)
    batch      Run a batch from a JSON file or stdin
    help       Show this help message

  Options:
    --version  Show version
    --help     Show this help message
`;

// Report the Bun requirement before commands fail inside Bun.serve or bunx.
if (typeof Bun === 'undefined') {
  console.error(
    'figma-pilot requires the Bun runtime, but is running under a different one.\n' +
      'Install Bun from https://bun.sh, then run: bunx --package figma-pilot-mcp figma-pilot <command>',
  );
  process.exit(1);
}

const command = process.argv[2];

if (command === '--version' || command === '-v') {
  console.log(VERSION);
  process.exit(0);
}

if (!command || command === 'help' || command === '--help' || command === '-h') {
  console.log(HELP);
  process.exit(0);
}

const commands: Record<string, () => Promise<void>> = {
  async init() {
    const { init } = await import('./cli/init.ts');
    const success = await init();
    process.exit(success ? 0 : 1);
  },
  async build() {
    const { buildPlugin } = await import('./cli/build.ts');
    const success = await buildPlugin();
    process.exit(success ? 0 : 1);
  },
  async start() {
    const { start } = await import('./cli/start.ts');
    await start();
  },
  async doctor() {
    const { doctor } = await import('./cli/doctor.ts');
    const passed = await doctor();
    process.exit(passed ? 0 : 1);
  },
};

async function run(name: string): Promise<void> {
  if (['selection', 'find', 'get', 'children', 'links', 'set', 'rename', 'create', 'batch'].includes(name)) {
    const { runCanvasCommand } = await import('./cli/canvas.ts');
    process.exitCode = await runCanvasCommand(name, process.argv.slice(3));
    return;
  }
  if (!Object.hasOwn(commands, name)) {
    console.error(`Unknown command: ${name}\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  await commands[name]!();
}

run(command).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
