import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { batchInput, executeBatch } from '../commands/batch.ts';
import { sendCommand } from '../utils/ws-bridge.ts';

export function registerBatchTools(server: McpServer): void {
  server.registerTool(
    'pilot_batch',
    {
      description: 'Execute multiple commands in sequence. Use $N to reference previous result (e.g., $0.id). [WRITE]',
      inputSchema: batchInput,
    },
    async (args) => {
      const result = await executeBatch(args, sendCommand);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        isError: !result.success,
      };
    },
  );
}
