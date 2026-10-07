import { afterEach, describe, expect, test } from 'bun:test';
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

function start(): void {
  config.socketPort = 0;
  server = relay.startWebSocketServer();
  config.socketPort = server.port!;
}

async function plugin(channel = 'test-channel'): Promise<WebSocket> {
  const socket = new WebSocket(relay.getWebSocketUrl());
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', channel }));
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

afterEach(() => {
  wsClient.stopWsClient();
  relay.disconnect();
  for (const socket of sockets.splice(0)) socket.close();
  server?.stop();
  server = undefined;
  config.socketPort = originalPort;
});

describe('WebSocket lifecycle', () => {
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
