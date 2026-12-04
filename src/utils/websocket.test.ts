import { afterEach, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { config } from '../config/index.ts';
import * as relay from './websocket.ts';
import * as wsClient from './ws-client.ts';

const originalPort = config.socketPort;
let server: ReturnType<typeof relay.startWebSocketServer> | undefined;
const sockets: WebSocket[] = [];

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for WebSocket state');
    await Bun.sleep(5);
  }
}

function start(options?: Parameters<typeof relay.startWebSocketServer>[0]): void {
  config.socketPort = 0;
  server = relay.startWebSocketServer(options);
  config.socketPort = server.port!;
}

async function plugin(channel = 'test-channel', role?: 'plugin'): Promise<WebSocket> {
  const socket = new WebSocket(relay.getWebSocketUrl());
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', channel, role }));
      resolve();
    };
    socket.onerror = () => reject(new Error('Plugin socket failed'));
  });
  return socket;
}

function reply(socket: WebSocket): void {
  socket.onmessage = (event) => {
    const data = JSON.parse(event.data as string);
    if (data.type !== 'broadcast') return;
    socket.send(
      JSON.stringify({
        type: 'broadcast',
        channel: data.channel,
        message: { id: data.message.id, success: true, result: { id: '1:23' } },
      }),
    );
  };
}

async function runCli(args: string[], input?: string) {
  const proc = Bun.spawn([process.execPath, resolve(import.meta.dir, '../cli.ts'), ...args], {
    env: { ...process.env, FIGMA_PILOT_CHANNEL: 'test-channel', FIGMA_WS_PORT: String(config.socketPort) },
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
  expect(stderr).toBe('');
  return { code, output: JSON.parse(stdout) };
}

function relayEnv(port: number): Record<string, string> {
  return { FIGMA_WS_HOST: 'localhost', FIGMA_WS_PORT: String(port), FIGMA_RUN_MODE: 'auto' };
}

afterEach(() => {
  wsClient.stopWsClient();
  relay.disconnect();
  for (const socket of sockets.splice(0)) socket.close();
  server?.stop();
  server = undefined;
  config.socketPort = originalPort;
});

describe('WebSocket lifecycle', () => {
  test('managed relay releases its port after the last agent disconnects with Figma still open', async () => {
    const idleTimeoutMs = 250;
    start({ idleTimeoutMs });
    await wsClient.connectWsClient();
    const socket = await plugin('test-channel', 'plugin');

    await Bun.sleep(idleTimeoutMs * 1.2);
    expect(socket.readyState).toBe(WebSocket.OPEN);

    wsClient.stopWsClient();
    await waitFor(() => socket.readyState === WebSocket.CLOSED);
    await expect(fetch(relay.getWebSocketUrl().replace('ws:', 'http:'))).rejects.toThrow();
  });

  test('concurrent MCP processes share a relay and can keep reading after one exits', async () => {
    const reservation = Bun.serve({ hostname: 'localhost', port: 0, fetch: () => new Response() });
    config.socketPort = reservation.port!;
    await reservation.stop(true);

    const first = new Client({ name: 'first', version: '1' });
    const second = new Client({ name: 'second', version: '1' });
    const clients = [first, second];
    const cli = resolve(import.meta.dir, '../cli.ts');
    try {
      await Promise.all(
        clients.map((client) =>
          client.connect(
            new StdioClientTransport({
              command: process.execPath,
              args: [cli, 'start'],
              env: relayEnv(config.socketPort),
            }),
            { timeout: 6000 },
          ),
        ),
      );
      await first.close();

      const socket = await plugin('test-channel', 'plugin');
      reply(socket);
      const options = { timeout: 2000 };
      await second.callTool({ name: 'pilot_connect', arguments: { channel: 'test-channel' } }, undefined, options);
      const result = await second.callTool({ name: 'pilot_get_selection', arguments: {} }, undefined, options);
      expect(result.isError).toBe(false);
      const response = result.content as { type: string; text: string }[];
      expect(JSON.parse(response[0]!.text)).toMatchObject({ success: true, result: { id: '1:23' } });
    } finally {
      await Promise.all(clients.map((client) => client.close()));
    }
  }, 10000);

  test('automatic start leaves an unrelated service on the configured port alone', async () => {
    const service = Bun.serve({ hostname: 'localhost', port: 0, fetch: () => new Response('unrelated service') });
    try {
      const cli = resolve(import.meta.dir, '../cli.ts');
      const proc = Bun.spawn([process.execPath, cli, 'start'], {
        env: { ...process.env, ...relayEnv(service.port!) },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stdout, stderr] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain('A different HTTP service is listening');
      expect(await (await fetch(service.url)).text()).toBe('unrelated service');
    } finally {
      await service.stop(true);
    }
  });

  test('routes commands to one registered plugin and releases the channel when it leaves', async () => {
    start();
    relay.connectToFigma('test-channel');
    const active = await plugin('test-channel', 'plugin');
    reply(active);
    await waitFor(relay.isConnected);

    const duplicate = await plugin('test-channel', 'plugin');
    const messages: unknown[] = [];
    duplicate.onmessage = (event) => messages.push(JSON.parse(event.data as string));
    await waitFor(() => messages.length > 0);
    expect(messages).toEqual([
      {
        type: 'join_result',
        channel: 'test-channel',
        success: false,
        error: 'A Figma plugin is already connected to this channel.',
      },
    ]);
    expect((await relay.sendCommand('get_node')).success).toBe(true);
    expect(messages).toHaveLength(1);

    active.close();
    await waitFor(() => !relay.isConnected());
    duplicate.send(JSON.stringify({ type: 'join', channel: 'test-channel', role: 'plugin' }));
    await waitFor(() => messages.length > 1);
    expect(messages[1]).toEqual({ type: 'join_result', channel: 'test-channel', success: true });
    reply(duplicate);
    expect((await relay.sendCommand('get_node')).success).toBe(true);
  });

  test('both bridges reject disconnected commands asynchronously', async () => {
    for (const bridge of [relay, wsClient]) {
      bridge.disconnect();
      let pending: Promise<unknown> | undefined;
      expect(() => {
        pending = bridge.sendCommand('get_node');
      }).not.toThrow();
      await expect(pending).rejects.toThrow('Not connected to Figma');
    }
  });

  test('relays commands and rejects pending work when the plugin closes', async () => {
    start();
    relay.connectToFigma('test-channel');
    const socket = await plugin();
    await waitFor(relay.isConnected);
    reply(socket);
    expect(await relay.sendCommand('get_node')).toMatchObject({ success: true, result: { id: '1:23' } });
    socket.onmessage = null;
    const pending = relay.sendCommand('get_node').catch((error: Error) => error.message);
    socket.close();
    expect(await pending).toBe('Figma plugin disconnected.');
    expect(relay.isConnected()).toBe(false);
  });

  test('switching channels cancels commands on the old channel', async () => {
    start();
    relay.connectToFigma('test-channel');
    await plugin();
    await waitFor(relay.isConnected);
    const pending = relay.sendCommand('get_node').catch((error: Error) => error.message);
    relay.connectToFigma('new-channel');
    expect(await pending).toBe('MCP disconnected from channel.');
    expect(relay.getChannel()).toBe('new-channel');
  });

  test('stopping the relay closes sockets, cancels pending work, and clears state', async () => {
    start();
    relay.connectToFigma('test-channel');
    const socket = await plugin();
    await waitFor(relay.isConnected);
    const pending = relay.sendCommand('get_node').catch((error: Error) => error.message);
    server?.stop();
    expect(await pending).toBe('WebSocket server stopped.');
    await waitFor(() => socket.readyState === WebSocket.CLOSED);
    expect(relay.isConnected()).toBe(false);
    expect(relay.getChannel()).toBeNull();
  });

  test('client disconnect rejects pending work immediately', async () => {
    start();
    await wsClient.connectWsClient();
    wsClient.connectToFigma('test-channel');
    const pending = wsClient.sendCommand('get_node').catch((error: Error) => error.message);
    wsClient.disconnect();
    expect(await pending).toBe('MCP disconnected from channel.');
    expect(wsClient.isConnected()).toBe(false);
  });

  test('CLI reads a compact selection and runs a batch through the relay without MCP', async () => {
    start();
    const socket = await plugin();
    await new Promise<void>((resolve) => {
      socket.onmessage = (event) => {
        if (JSON.parse(event.data as string).type === 'pong') resolve();
      };
      socket.send(JSON.stringify({ type: 'ping' }));
    });

    const calls: { command: string; params: Record<string, unknown> }[] = [];
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data as string);
      if (data.type !== 'broadcast' || typeof data.message.command !== 'string') return;
      const { id, command, params } = data.message;
      calls.push({ command, params });
      const result =
        command === 'get_selection'
          ? { count: 1, nodes: [{ id: '1:23', name: 'Card', type: 'FRAME', width: 300 }] }
          : { id: params.nodeId ?? '1:24' };
      const response =
        command === 'set_name' ? { id, success: false, error: 'Node is locked' } : { id, success: true, result };
      socket.send(JSON.stringify({ type: 'broadcast', channel: data.channel, message: response }));
    };

    expect(await runCli(['selection'])).toEqual({
      code: 0,
      output: { count: 1, nodes: [{ id: '1:23', name: 'Card', type: 'FRAME' }] },
    });

    const commands = [
      { command: 'create_frame', params: { name: 'Card' } },
      { command: 'set_name', params: { nodeId: '$0.id', name: 'New name' } },
      { command: 'get_selection', params: {} },
    ];
    expect(await runCli(['batch', '--file', '-'], JSON.stringify({ commands }))).toEqual({
      code: 1,
      output: {
        success: false,
        results: [{ id: '1:24' }, null],
        errors: [{ index: 1, command: 'set_name', error: 'Node is locked', code: 'NODE_LOCKED' }],
        executed: 2,
        total: 3,
      },
    });
    expect(calls).toEqual([
      { command: 'get_selection', params: {} },
      { command: 'create_frame', params: { name: 'Card' } },
      { command: 'set_name', params: { nodeId: '1:24', name: 'New name' } },
    ]);
  });

  test('CLI pages direct children in layer order and rejects mismatched and stale cursors', async () => {
    start();
    const socket = await plugin();
    const layers = Array.from({ length: 52 }, (_, index) => ({
      id: `1:${100 + index}`,
      name: `Layer ${index}`,
      type: index === 51 ? 'FRAME' : 'RECTANGLE',
      ...(index === 51 ? { children: [{ id: '1:200', name: 'Nested', type: 'TEXT' }] } : {}),
    }));
    const parent = { id: '1:23', name: 'Parent', type: 'FRAME', children: layers };
    const originalFigma = Reflect.get(globalThis, 'figma');
    Reflect.set(globalThis, 'figma', {
      fileKey: 'test',
      getNodeByIdAsync: async (id: string) => (id === parent.id ? parent : layers.find((layer) => layer.id === id)),
    });

    try {
      const { readingHandlers } = await import(new URL('../plugin/reading.ts', import.meta.url).href);
      socket.onmessage = async ({ data: raw }) => {
        const { type, channel, message } = JSON.parse(raw as string);
        if (type !== 'broadcast' || message.command !== 'get_children_page') return;
        let response: Record<string, unknown>;
        try {
          response = { success: true, result: await readingHandlers.get_children_page(message.params) };
        } catch (error) {
          response = { success: false, error: (error as Error).message };
        }
        socket.send(JSON.stringify({ type: 'broadcast', channel, message: { id: message.id, ...response } }));
      };

      const first = await runCli(['children', '--id', parent.id]);
      expect(first.code).toBe(0);
      expect(first.output.nodes).toHaveLength(50);
      expect(first.output.nodes[0]).toEqual({ id: '1:151', name: 'Layer 51', type: 'FRAME', childCount: 1 });
      expect(first.output.nodes[49].id).toBe('1:102');
      const cursor = first.output.nextCursor;
      expect(typeof cursor).toBe('string');
      const second = await runCli(['children', '--id', parent.id, '--cursor', cursor]);
      expect(second.output.nodes.map((node: { id: string }) => node.id)).toEqual(['1:101', '1:100']);
      expect(second.output.nextCursor).toBeNull();

      for (const args of [
        ['--id', parent.id, '--limit', '51'],
        ['--id', '1:151', '--cursor', cursor],
        ['--id', parent.id, '--cursor', cursor, '--channel', 'test-other-channel'],
      ]) {
        expect(await runCli(['children', ...args])).toMatchObject({ code: 2, output: { code: 'INVALID_PARAMS' } });
      }
      layers.shift();
      expect(await runCli(['children', '--id', parent.id, '--cursor', cursor])).toMatchObject({
        code: 1,
        output: { code: 'STALE_CURSOR' },
      });
    } finally {
      Reflect.set(globalThis, 'figma', originalFigma);
    }
  });

  test('client reconnect rejoins its channel and resumes command delivery', async () => {
    start();
    await wsClient.connectWsClient();
    wsClient.connectToFigma('test-channel');
    const pending = wsClient.sendCommand('get_node').catch((error: Error) => error.message);
    server?.stop();
    expect(await pending).toBe('WebSocket connection closed.');
    server = relay.startWebSocketServer();
    const socket = await plugin();
    reply(socket);
    await waitFor(wsClient.isConnected);
    expect(wsClient.getChannel()).toBe('test-channel');
    expect(await wsClient.sendCommand('get_node')).toMatchObject({ success: true, result: { id: '1:23' } });
  }, 10000);
});
