#!/usr/bin/env bun
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config, SERVER_NAME, SERVER_VERSION } from './config/index.ts';
import { registerPrompts } from './prompts/index.ts';
import { registerTools } from './tools/index.ts';
import { logger } from './utils/logger.ts';
import { ensureRelay, isLoopbackRelay, MANAGED_RELAY_ARG, MANAGED_RELAY_IDLE_MS } from './utils/managed-relay.ts';
import { setBridge } from './utils/ws-bridge.ts';

// Run Mode
type RunMode = 'auto' | 'all' | 'mcp' | 'ws';

function parseRunMode(): RunMode {
  const arg = process.argv.slice(2).find((value) => value.startsWith('--mode='));
  const mode = arg === undefined ? process.env.FIGMA_RUN_MODE || 'auto' : arg.slice('--mode='.length);
  if (mode === 'auto' || mode === 'all' || mode === 'mcp' || mode === 'ws') return mode;
  throw new Error(`Invalid mode: ${mode}. Use auto|all|mcp|ws.`);
}

// Shutdown
function setupShutdownHandlers(cleanup: () => void, watchStdin = true): void {
  let isShuttingDown = false;

  function shutdown(reason: string, exitCode = 0): void {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info(`Shutting down (${reason})...`);
    cleanup();
    process.exit(exitCode);
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => shutdown(signal));
  }

  if (watchStdin) {
    process.stdin.on('close', () => shutdown('stdin close'));
    process.stdin.on('end', () => shutdown('stdin end'));
  }

  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', error);
    shutdown('uncaughtException', 1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', reason);
    shutdown('unhandledRejection', 1);
  });
}

// Mode: WS Only
async function startWsOnly(managed: boolean): Promise<void> {
  if (managed && !isLoopbackRelay()) throw new Error('An automatically started relay must use a loopback host.');

  const { startWebSocketServer } = await import('./utils/websocket.ts');
  const wsServer = startWebSocketServer(
    managed
      ? { hostname: config.socketHost.replace(/^\[(.*)\]$/, '$1'), idleTimeoutMs: MANAGED_RELAY_IDLE_MS }
      : undefined,
  );

  setupShutdownHandlers(() => wsServer.stop(), !managed);
  logger.info('Running in WS-only mode. Waiting for connections...');

  await wsServer.closed;
  if (managed) process.exit(0);
}

async function startStdioServer(cleanup: () => void): Promise<void> {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerTools(server);
  registerPrompts(server);
  setupShutdownHandlers(cleanup);
  await server.connect(new StdioServerTransport());
}

// Mode: MCP Only
async function startMcpOnly(): Promise<void> {
  const wsClient = await import('./utils/ws-client.ts');

  setBridge(wsClient);
  await wsClient.connectWsClient();
  await startStdioServer(() => wsClient.stopWsClient());
  logger.info('MCP server started (client mode, connected to external WS)');
}

// Mode: All
async function startAll(): Promise<void> {
  const wsModule = await import('./utils/websocket.ts');
  const wsServer = wsModule.startWebSocketServer();

  setBridge(wsModule);
  await startStdioServer(() => wsServer.stop());
  logger.info('MCP server started (all-in-one mode)');
}

// Main
export async function startServer(): Promise<void> {
  const mode = parseRunMode();
  logger.info(`Starting ${SERVER_NAME} v${SERVER_VERSION} (mode: ${mode})`);

  switch (mode) {
    case 'auto':
      await ensureRelay();
      await startMcpOnly();
      break;
    case 'ws':
      await startWsOnly(process.argv.slice(2).includes(MANAGED_RELAY_ARG));
      break;
    case 'mcp':
      await startMcpOnly();
      break;
    case 'all':
      await startAll();
      break;
  }
}

if (import.meta.main) {
  startServer().catch((error) => {
    logger.error('Failed to start server', error);
    process.exit(1);
  });
}
