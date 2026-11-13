import { parseArgs } from 'node:util';
import { z } from 'zod';
import { batchInput, executeBatch } from '../commands/batch.ts';
import { connectWsClient, sendCommand, stopWsClient } from '../utils/ws-client.ts';

const selectionOutput = z.object({
  count: z.number(),
  nodes: z.array(z.object({ id: z.string(), name: z.string(), type: z.string() })),
});

async function inspectSelection() {
  const response = await sendCommand('get_selection');
  if (!response.success) throw new Error(response.error || 'Could not read the current selection.');
  return selectionOutput.parse(response.result);
}

export async function runCanvasCommand(command: 'selection' | 'batch', args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      channel: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      ...(command === 'batch' ? { file: { type: 'string' } } : {}),
    },
  });

  if (values.help) {
    const input = command === 'batch' ? ' --file <path|->' : '';
    console.log(`Usage: figma-pilot ${command}${input} [--channel <channel>]`);
    console.log('Set FIGMA_PILOT_CHANNEL to supply the channel by default.');
    return 0;
  }

  const channel = (values.channel ?? process.env.FIGMA_PILOT_CHANNEL)?.trim();
  if (!channel)
    throw new Error('Specify --channel or set FIGMA_PILOT_CHANNEL to the channel shown in the Figma plugin.');

  let batch: z.output<typeof batchInput> | undefined;
  if (command === 'batch') {
    const file = values.file;
    if (typeof file !== 'string' || !file) {
      throw new Error('Specify --file <path> or --file - to read JSON from stdin.');
    }
    const json = file === '-' ? await Bun.stdin.text() : await Bun.file(file).text();
    batch = batchInput.parse(JSON.parse(json));
  }

  try {
    await connectWsClient({ channel, reconnect: false, quiet: true });
    if (batch) {
      const result = await executeBatch(batch, sendCommand);
      console.log(JSON.stringify(result));
      return result.success ? 0 : 1;
    }

    console.log(JSON.stringify(await inspectSelection()));
    return 0;
  } finally {
    stopWsClient();
  }
}
