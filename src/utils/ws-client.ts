import { config } from '../config/index.ts';
import type { FigmaCommand, FigmaResponse, PendingRequest } from '../types/index.ts';
import { InFlightRequestError } from './errors.ts';
import { logger } from './logger.ts';
import { RELAY_CLIENT_PATH } from './websocket.ts';

// State
let ws: WebSocket | null = null;
let mcpChannel: string | null = null;
const pendingRequests = new Map<string, PendingRequest>();
let reconnectTimer: Timer | null = null;

// Connection
export function getWebSocketUrl(): string {
  return `ws://${config.socketHost}:${config.socketPort}`;
}

function handleMessage(event: MessageEvent): void {
  try {
    const data = JSON.parse(event.data as string);

    if (data.type === 'ping') {
      ws?.send(JSON.stringify({ type: 'pong' }));
      return;
    }
    if (data.channel !== mcpChannel) return;
    if (data.type === 'plugin_disconnected') {
      rejectAllPending('Figma plugin disconnected.');
      return;
    }
    if (data.type !== 'broadcast' || !data.message) return;

    const response = data.message as FigmaResponse;
    if (typeof response.success !== 'boolean') return;
    const pending = pendingRequests.get(response.id);
    if (pending) {
      clearTimeout(pending.timeout);
      pendingRequests.delete(response.id);
      pending.resolve(response);
    }
  } catch (err) {
    logger.error('Failed to parse WS message', err);
  }
}

function rejectAllPending(reason: string): void {
  for (const pending of pendingRequests.values()) {
    clearTimeout(pending.timeout);
    pending.reject(new InFlightRequestError(reason));
  }
  pendingRequests.clear();
}

export function connectWsClient({
  channel = mcpChannel,
  reconnect = true,
  quiet = false,
}: {
  channel?: string | null;
  reconnect?: boolean;
  quiet?: boolean;
} = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = getWebSocketUrl();
    if (!quiet) logger.info(`Connecting to external WebSocket server at ${url}`);

    ws = new WebSocket(`${url}${RELAY_CLIENT_PATH}`);
    mcpChannel = channel;

    ws.onopen = () => {
      if (mcpChannel) {
        ws?.send(JSON.stringify({ type: 'join', channel: mcpChannel, role: 'client' }));
      }
      if (!quiet) logger.info('Connected to external WebSocket server');
      resolve();
    };

    ws.onmessage = handleMessage;

    ws.onclose = () => {
      if (!quiet) logger.warn('WebSocket connection closed');
      ws = null;
      rejectAllPending('WebSocket connection closed.');
      // Auto-reconnect after 3s
      if (reconnect && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectWsClient().catch((err) => logger.error('Reconnect failed', err));
        }, 3000);
      }
    };

    ws.onerror = (err) => {
      if (!quiet) logger.error('WebSocket connection error', err);
      reject(new Error(`Failed to connect to WebSocket server at ${url}`));
    };
  });
}

export function stopWsClient(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    ws.onclose = null; // prevent reconnect
    ws.close();
    ws = null;
  }
  rejectAllPending('WebSocket client stopped.');
  mcpChannel = null;
}

// MCP Client Functions
export function isConnected(): boolean {
  return Boolean(mcpChannel && ws?.readyState === WebSocket.OPEN);
}

export function getChannel(): string | null {
  return mcpChannel;
}

export function connectToFigma(channel: string): void {
  if (mcpChannel && mcpChannel !== channel) disconnect();
  mcpChannel = channel;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'join', channel, role: 'client' }));
  }

  logger.info('MCP connected to channel (client mode)', { channel });
}

export function disconnect(): void {
  if (mcpChannel && ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'leave', channel: mcpChannel }));
  }
  mcpChannel = null;
  rejectAllPending('MCP disconnected from channel.');
  logger.info('MCP disconnected from channel');
}

export function sendCommand(command: string, params: Record<string, unknown> = {}): Promise<FigmaResponse> {
  if (!mcpChannel) {
    return Promise.reject(new Error('Not connected to Figma. Use pilot_connect first.'));
  }

  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error('WebSocket not connected to server.'));
  }

  const id = crypto.randomUUID();
  const figmaCommand: FigmaCommand = { id, command, params };

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new InFlightRequestError(`Command timeout: ${command}`));
    }, config.requestTimeout);

    pendingRequests.set(id, { resolve, reject, timeout });

    ws!.send(
      JSON.stringify({
        type: 'message',
        channel: mcpChannel,
        message: figmaCommand,
      }),
    );

    logger.debug('Sent command (client mode)', { command, id });
  });
}
