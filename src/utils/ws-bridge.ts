import type { FigmaResponse } from '../types/index.ts';

interface Bridge {
  sendCommand(command: string, params: Record<string, unknown>): Promise<FigmaResponse>;
  connectToFigma(channel: string): void;
  disconnect(): void;
  isConnected(): boolean;
  getChannel(): string | null;
  getWebSocketUrl(): string;
}

// Select the built-in relay or external client before registering MCP tools.
let bridge: Bridge;

export function setBridge(backend: Bridge): void {
  bridge = backend;
}

export function sendCommand(command: string, params: Record<string, unknown> = {}): Promise<FigmaResponse> {
  return bridge.sendCommand(command, params);
}

export function connectToFigma(channel: string): void {
  bridge.connectToFigma(channel);
}

export function disconnect(): void {
  bridge.disconnect();
}

export function isConnected(): boolean {
  return bridge.isConnected();
}

export function getChannel(): string | null {
  return bridge.getChannel();
}

export function getWebSocketUrl(): string {
  return bridge.getWebSocketUrl();
}
