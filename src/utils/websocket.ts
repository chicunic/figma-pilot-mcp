import { config } from '../config/index.ts';
import type { FigmaCommand, FigmaResponse, PendingRequest } from '../types/index.ts';
import { InFlightRequestError } from './errors.ts';
import { logger } from './logger.ts';

// Types
interface ServerWebSocket {
  send(data: string): void;
  close(): void;
  readyState: number;
  data: { agent: boolean };
}

type ChannelRole = 'plugin' | 'client' | 'legacy';

interface Client {
  ws: ServerWebSocket;
  channels: Map<string, ChannelRole>;
  lastPing: number;
}

// Constants
const HEARTBEAT_INTERVAL = 30000;
const HEARTBEAT_TIMEOUT = 10000;
export const RELAY_IDENTITY = 'Figma Pilot WebSocket Server';
export const RELAY_CLIENT_PATH = '/client';

// State
const clients = new Map<ServerWebSocket, Client>();
const channels = new Map<string, Set<ServerWebSocket>>();
const plugins = new Map<string, ServerWebSocket>();
const pendingRequests = new Map<string, PendingRequest>();
let mcpChannel: string | null = null;

// Channel Management
function joinChannel(ws: ServerWebSocket, channel: string, role: ChannelRole): void {
  const client = clients.get(ws);
  if (!client) return;

  if (role === 'plugin') {
    const active = plugins.get(channel);
    const success = !active || active === ws;
    ws.send(
      JSON.stringify({
        type: 'join_result',
        channel,
        success,
        error: success ? undefined : 'A Figma plugin is already connected to this channel.',
      }),
    );
    if (!success) return;
    plugins.set(channel, ws);
  }
  client.channels.set(channel, role);

  const channelClients = channels.get(channel) ?? new Set<ServerWebSocket>();
  channelClients.add(ws);
  channels.set(channel, channelClients);

  logger.info('Client joined channel', { channel });
}

function leaveChannel(ws: ServerWebSocket, channel: string): void {
  const client = clients.get(ws);
  if (!client) return;

  client.channels.delete(channel);
  channels.get(channel)?.delete(ws);
  if (plugins.get(channel) === ws) {
    plugins.delete(channel);
    broadcastToChannel(channel, { type: 'plugin_disconnected', channel });
    if (channel === mcpChannel) rejectAllPending('Figma plugin disconnected.');
  }

  if (channels.get(channel)?.size === 0) {
    channels.delete(channel);
  }

  logger.info('Client left channel', { channel });
}

// Message Handling
function broadcastToChannel(channel: string, data: unknown, sender?: ServerWebSocket): void {
  const channelClients = channels.get(channel);
  if (!channelClients) return;

  const message = JSON.stringify(data);
  for (const client of channelClients) {
    if (client !== sender && client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

function commandRecipients(channel: string, sender?: ServerWebSocket): ServerWebSocket[] {
  const plugin = plugins.get(channel);
  if (plugin) return plugin !== sender && plugin.readyState === WebSocket.OPEN ? [plugin] : [];
  return [...(channels.get(channel) ?? [])].filter(
    (ws) => ws !== sender && ws.readyState === WebSocket.OPEN && clients.get(ws)?.channels.get(channel) === 'legacy',
  );
}

function relayCommand(channel: string, message: FigmaCommand, sender?: ServerWebSocket): boolean {
  const recipients = commandRecipients(channel, sender);
  const payload = JSON.stringify({ type: 'broadcast', channel, message });
  for (const recipient of recipients) recipient.send(payload);
  return recipients.length > 0;
}

function handleBroadcastResponse(channel: string, message: unknown): void {
  if (channel !== mcpChannel || !message) return;

  const response = message as FigmaResponse;
  if (typeof response.success !== 'boolean') return;
  const pending = pendingRequests.get(response.id);
  if (pending) {
    clearTimeout(pending.timeout);
    pendingRequests.delete(response.id);
    pending.resolve(response);
  }
}

function rejectAllPending(reason: string): void {
  for (const pending of pendingRequests.values()) {
    clearTimeout(pending.timeout);
    pending.reject(new InFlightRequestError(reason));
  }
  pendingRequests.clear();
}

function handleMessage(ws: ServerWebSocket, message: string | Buffer): void {
  try {
    const data = JSON.parse(message.toString());

    switch (data.type) {
      case 'join':
        if (typeof data.channel === 'string' && data.channel) {
          const role = data.role === 'plugin' || data.role === 'client' ? data.role : 'legacy';
          joinChannel(ws, data.channel, role);
        }
        break;

      case 'leave':
        leaveChannel(ws, data.channel);
        break;

      case 'message':
        if (typeof data.message?.id !== 'string' || typeof data.message?.command !== 'string') break;
        if (!relayCommand(data.channel, data.message, ws)) {
          ws.send(
            JSON.stringify({
              type: 'broadcast',
              channel: data.channel,
              message: { id: data.message.id, success: false, error: 'No Figma plugin connected to this channel.' },
            }),
          );
        }
        break;

      case 'broadcast':
        if (plugins.has(data.channel) && plugins.get(data.channel) !== ws) break;
        if (typeof data.message?.id !== 'string' || typeof data.message?.success !== 'boolean') break;
        handleBroadcastResponse(data.channel, data.message);
        broadcastToChannel(data.channel, data, ws);
        break;

      case 'ping':
        ws.send(JSON.stringify({ type: 'pong' }));
        break;

      case 'pong': {
        const client = clients.get(ws);
        if (client) {
          client.lastPing = Date.now();
        }
        break;
      }

      default:
        logger.warn('Unknown message type', { type: data.type });
    }
  } catch (err) {
    logger.error('Failed to parse message', err);
  }
}

// Heartbeat
function startHeartbeat(): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const now = Date.now();
    for (const [ws, client] of clients) {
      if (now - client.lastPing > HEARTBEAT_INTERVAL + HEARTBEAT_TIMEOUT) {
        logger.warn('Client heartbeat timeout, closing connection');
        ws.close();
        continue;
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }
  }, HEARTBEAT_INTERVAL);
}

// WebSocket Server
interface WebSocketServer {
  stop(): void;
  port: number | undefined;
  closed: Promise<void>;
}

export function startWebSocketServer({
  hostname,
  idleTimeoutMs,
}: {
  hostname?: string;
  idleTimeoutMs?: number;
} = {}): WebSocketServer {
  try {
    let stopped = false;
    let idleTimer: Timer | undefined;
    let agentClients = 0;
    const closed = Promise.withResolvers<void>();
    const server = Bun.serve({
      hostname,
      port: config.socketPort,
      fetch(req, server) {
        const agent = new URL(req.url).pathname === RELAY_CLIENT_PATH;
        if (server.upgrade(req, { data: { agent } })) {
          return;
        }
        if (agent) refreshIdleTimer();
        return new Response(RELAY_IDENTITY, { status: 200 });
      },
      websocket: {
        open(ws: ServerWebSocket) {
          clients.set(ws, { ws, channels: new Map(), lastPing: Date.now() });
          if (ws.data.agent) {
            agentClients++;
            refreshIdleTimer();
          }
          logger.info('Client connected', { total: clients.size });
        },
        message: handleMessage,
        close(ws: ServerWebSocket) {
          const client = clients.get(ws);
          if (client) {
            for (const channel of client.channels.keys()) {
              leaveChannel(ws, channel);
            }
            clients.delete(ws);
            if (ws.data.agent) {
              agentClients--;
              refreshIdleTimer();
            }
          }

          // Fail in-flight commands immediately once the MCP channel has no peers left
          if (pendingRequests.size > 0 && !isConnected()) {
            rejectAllPending('Figma plugin disconnected.');
          }

          logger.info('Client disconnected', { total: clients.size });
        },
      },
    });

    const heartbeatTimer = startHeartbeat();
    logger.info(`WebSocket server running on ws://localhost:${server.port}`);

    function refreshIdleTimer(): void {
      clearTimeout(idleTimer);
      if (!stopped && idleTimeoutMs !== undefined && agentClients === 0) {
        idleTimer = setTimeout(stop, idleTimeoutMs);
      }
    }

    function stop(): void {
      if (stopped) return;
      stopped = true;
      clearTimeout(idleTimer);
      clearInterval(heartbeatTimer);
      rejectAllPending('WebSocket server stopped.');
      server.stop(true);
      clients.clear();
      channels.clear();
      plugins.clear();
      mcpChannel = null;
      closed.resolve();
    }

    refreshIdleTimer();
    return { port: server.port, stop, closed: closed.promise };
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') {
      throw new Error(
        `Port ${config.socketPort} is already in use. Please stop the other process or change FIGMA_WS_PORT.`,
      );
    }
    throw error;
  }
}

// MCP Client Functions
export function getWebSocketUrl(): string {
  return `ws://${config.socketHost}:${config.socketPort}`;
}

export function isConnected(): boolean {
  return Boolean(mcpChannel && commandRecipients(mcpChannel).length);
}

export function getChannel(): string | null {
  return mcpChannel;
}

export function connectToFigma(channel: string): void {
  if (mcpChannel && mcpChannel !== channel) disconnect();
  mcpChannel = channel;

  if (!isConnected()) {
    logger.warn('No Figma plugin connected to channel yet', { channel });
  }

  logger.info('MCP connected to channel', { channel });
}

export function disconnect(): void {
  mcpChannel = null;
  rejectAllPending('MCP disconnected from channel.');
  logger.info('MCP disconnected from channel');
}

export function sendCommand(command: string, params: Record<string, unknown> = {}): Promise<FigmaResponse> {
  if (!mcpChannel) {
    return Promise.reject(new Error('Not connected to Figma. Use pilot_connect first.'));
  }

  if (!isConnected()) {
    return Promise.reject(new Error('No Figma plugin connected to this channel.'));
  }

  const id = crypto.randomUUID();
  const figmaCommand: FigmaCommand = { id, command, params };

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new InFlightRequestError(`Command timeout: ${command}`));
    }, config.requestTimeout);

    pendingRequests.set(id, { resolve, reject, timeout });

    relayCommand(mcpChannel!, figmaCommand);

    logger.debug('Sent command', { command, id });
  });
}
