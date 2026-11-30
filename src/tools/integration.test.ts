import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { config } from '../config/index.ts';
import { registerPrompts } from '../prompts/index.ts';
import { setBridge } from '../utils/ws-bridge.ts';
import { registerTools } from './index.ts';

const originalMode = config.mode;
let client: Client;
let server: McpServer;
let calls: { command: string; params: Record<string, unknown> }[];
let failedCommands: Set<string>;

async function connect(): Promise<void> {
  server = new McpServer({ name: 'integration-test', version: '1.0.0' });
  registerTools(server);
  registerPrompts(server);
  client = new Client({ name: 'integration-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
}

async function call(name: string, args: Record<string, unknown>) {
  const response = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const content = response.content.find((item) => item.type === 'text');
  if (content?.type !== 'text') throw new Error('Expected a text response');
  return { isError: response.isError, data: JSON.parse(content.text) };
}

beforeEach(async () => {
  config.mode = 'read-write';
  calls = [];
  failedCommands = new Set();
  setBridge({
    async sendCommand(command, params) {
      calls.push({ command, params });
      if (failedCommands.has(command)) {
        return { id: 'response', success: false, error: 'Plugin failed' };
      }
      return { id: 'response', success: true, result: { id: params.nodeId ?? '1:23', name: 'Card', width: 300 } };
    },
    connectToFigma() {},
    disconnect() {},
    isConnected: () => true,
    getChannel: () => 'test-channel',
    getWebSocketUrl: () => 'ws://localhost:3846',
  });
  await connect();
});

afterEach(async () => {
  await client.close();
  await server.close();
  config.mode = originalMode;
});

describe('MCP tool registration', () => {
  test('lists 97 tools by default and offers fields only on reads', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(97);
    for (const tool of tools) {
      const hasFields = Object.hasOwn(tool.inputSchema.properties ?? {}, 'fields');
      expect(hasFields).toBe(tool.description?.includes('[READ]') ?? false);
    }
  });

  test('omits the 25 read tools in write-only mode', async () => {
    await client.close();
    await server.close();
    config.mode = 'write-only';
    await connect();
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(72);
    expect(tools.some((tool) => tool.description?.includes('[READ]'))).toBe(false);
  });

  test('rejects empty node arrays before dispatching either write path', async () => {
    for (const name of ['pilot_set_opacity', 'pilot_set_text']) {
      const response = await call(name, { nodeId: [], opacity: 0.5, characters: 'Title' });
      expect(response.isError).toBe(true);
      expect(response.data).toMatchObject({ error: true, code: 3002 });
    }
    expect(calls).toHaveLength(0);
  });

  test('reports resolver errors per node instead of escaping the batch response', async () => {
    const response = await call('pilot_set_layout_child', {
      nodeId: ['1:23', '1:24'],
      positioning: 'ABSOLUTE',
      horizontalSizing: 'FILL',
    });
    expect(response.isError).toBe(true);
    expect(response.data.count).toEqual({ total: 2, success: 0, failed: 2 });
    expect(response.data.errors[0]).toContain('1:23: Ambiguous parameters');
    expect(response.data.errors[1]).toContain('1:24: Ambiguous parameters');
    expect(calls).toHaveLength(0);
  });

  test('filters read results and keeps valid layout dispatch working', async () => {
    const read = await call('pilot_get_node', { nodeId: '1:23', fields: ['id', 'name'] });
    expect(read.data.result).toEqual({ id: '1:23', name: 'Card' });
    const write = await call('pilot_set_layout_child', { nodeId: ['1:23'], horizontalSizing: 'FILL' });
    expect(write.isError).toBe(false);
    expect(calls[1]).toEqual({
      command: 'set_layout_sizing',
      params: { nodeId: '1:23', horizontal: 'FILL', vertical: undefined },
    });
  });

  test('applies text edits in order and preserves empty content and transparent color', async () => {
    const response = await call('pilot_set_text', {
      nodeId: '1:23',
      characters: '',
      fontSize: 16,
      fontFamily: 'Inter',
      fontStyle: 'Bold',
      color: { r: 0, g: 0, b: 0, a: 0 },
    });
    expect(calls).toEqual([
      { command: 'set_text_content', params: { nodeId: '1:23', characters: '' } },
      { command: 'set_font_size', params: { nodeId: '1:23', fontSize: 16 } },
      { command: 'set_font_name', params: { nodeId: '1:23', family: 'Inter', style: 'Bold' } },
      { command: 'set_text_color', params: { nodeId: '1:23', r: 0, g: 0, b: 0, a: 0 } },
    ]);
    expect(response.isError).toBe(false);
    expect(response.data.success).toBe(true);
    expect(response.data.results).toHaveLength(4);
    expect(response.data).not.toHaveProperty('count');
  });

  test('continues text edits after a command failure and retains the multi-node response', async () => {
    failedCommands.add('set_font_size');
    const response = await call('pilot_set_text', {
      nodeId: ['1:23', '1:24'],
      characters: 'Title',
      fontSize: 16,
      textAlignHorizontal: 'CENTER',
    });
    expect(calls.map(({ command, params }) => [command, params.nodeId])).toEqual([
      ['set_text_content', '1:23'],
      ['set_font_size', '1:23'],
      ['set_text_align', '1:23'],
      ['set_text_content', '1:24'],
      ['set_font_size', '1:24'],
      ['set_text_align', '1:24'],
    ]);
    expect(response.isError).toBe(false);
    expect(response.data.success).toBe(false);
    expect(response.data.results).toHaveLength(4);
    expect(response.data.errors).toEqual(['set_font_size: Plugin failed', 'set_font_size: Plugin failed']);
    expect(response.data.count).toEqual({ total: 2, success: 0, failed: 2 });
  });

  test('all prompt and README tool references exist in tools/list', async () => {
    const names = new Set((await client.listTools()).tools.map((tool) => tool.name));
    const { prompts } = await client.listPrompts();
    expect(prompts).toHaveLength(13);
    for (const prompt of prompts) {
      const result = await client.getPrompt({ name: prompt.name });
      for (const message of result.messages) {
        if (message.content.type !== 'text') continue;
        for (const name of message.content.text.match(/pilot_\w+/g) ?? []) expect(names.has(name)).toBe(true);
      }
    }
    const readme = await Bun.file(new URL('../../README.md', import.meta.url)).text();
    const documented = new Set(readme.match(/pilot_\w+/g));
    expect([...documented].sort()).toEqual([...names].sort());
  });
});

describe('pilot_batch error handling', () => {
  const commands = [
    { command: 'create_frame', params: {} },
    { command: 'resize_node', params: { nodeId: '$0.missing' } },
    { command: 'set_name', params: { nodeId: '$0.id', name: 'Renamed' } },
  ];

  test('continues after a reference error when stopOnError is false', async () => {
    const response = await call('pilot_batch', { commands, stopOnError: false });
    expect(response.isError).toBe(true);
    expect(response.data).toMatchObject({ success: false, executed: 3, total: 3 });
    expect(response.data.results[1]).toBeNull();
    expect(response.data.errors).toEqual([
      { index: 1, command: 'resize_node', error: 'Cannot resolve path .missing on result $0' },
    ]);
    expect(calls.map((entry) => entry.command)).toEqual(['create_frame', 'set_name']);
    expect(calls[1]?.params.nodeId).toBe('1:23');
  });

  test('retains the failed slot and prior results when stopping on a reference error', async () => {
    const response = await call('pilot_batch', { commands });
    expect(response.isError).toBe(true);
    expect(response.data).toMatchObject({ success: false, executed: 2, total: 3 });
    expect(response.data.results).toEqual([{ id: '1:23', name: 'Card', width: 300 }, null]);
    expect(calls).toHaveLength(1);
  });

  test('marks plugin failures as errors even when continuing', async () => {
    failedCommands.add('set_name');
    const response = await call('pilot_batch', {
      commands: [
        { command: 'set_name', params: { nodeId: '1:23', name: 'Renamed' } },
        { command: 'create_frame', params: {} },
      ],
      stopOnError: false,
    });
    expect(response.isError).toBe(true);
    expect(response.data).toMatchObject({ success: false, executed: 2, total: 2 });
    expect(response.data.results[0]).toBeNull();
    expect(response.data.errors[0].error).toBe('Plugin failed');
  });

  test('preflights later commands and literal parameters before dispatching any writes', async () => {
    const response = await call('pilot_batch', {
      commands: [
        { command: 'create_frame', params: {} },
        { command: 'set_corner_radius', params: { nodeId: '$0.id', radius: 'invalid' } },
        { command: 'set_name', params: { nodeId: '$3.id', name: 'Renamed' } },
        { command: 'unknown_command', params: {} },
      ],
      stopOnError: false,
    });
    expect(response.isError).toBe(true);
    expect(response.data).toMatchObject({ executed: 0, results: [], total: 4 });
    expect(response.data.errors.map(({ index }: { index: number }) => index)).toEqual([1, 2, 3]);
    expect(calls).toHaveLength(0);
  });
});
