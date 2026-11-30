import { isPluginCommand, isReadCommand, type PluginCommand } from '../commands/catalog.ts';
import { creationHandlers } from './creation.ts';
import { modificationHandlers } from './modification.ts';
import { readingHandlers } from './reading.ts';
import type { CommandHandler, CommandMessage } from './shared.ts';
import { eventSubscriptions, FILE_CHANNEL } from './shared.ts';

const commandHandlers = {
  ...creationHandlers,
  ...modificationHandlers,
  ...readingHandlers,
} satisfies Record<PluginCommand, CommandHandler>;
let lastWrite = Promise.resolve();
const pendingReads = new Set<Promise<void>>();

function scheduleCommand(command: CommandMessage): Promise<void> {
  if (isReadCommand(command.command)) {
    const read = lastWrite.then(() => handleCommand(command));
    pendingReads.add(read);
    return read.finally(() => pendingReads.delete(read));
  }

  const write = Promise.allSettled([lastWrite, ...pendingReads]).then(() => handleCommand(command));
  lastWrite = write.catch(() => {});
  return write;
}

// Command Processing
async function handleCommand(cmd: CommandMessage): Promise<void> {
  const { id, command, params } = cmd;
  if (!isPluginCommand(command)) {
    sendResponse(id, false, null, `Unknown command: ${command}`);
    return;
  }

  try {
    const result = await commandHandlers[command](params);
    sendResponse(id, true, result);
  } catch (err) {
    console.error(`Command failed: ${command}`, err);
    sendResponse(id, false, null, (err as Error).message);
  }
}

function sendResponse(id: string, success: boolean, result: unknown, error?: string): void {
  figma.ui.postMessage({
    type: 'command-response',
    response: { id, success, result, error },
  });
}

// Initialization
figma.showUI(__html__, { width: 280, height: 330 });

figma.ui.postMessage({
  type: 'file-info',
  fileKey: figma.fileKey,
  fileName: figma.root.name,
  channel: FILE_CHANNEL,
});

figma.on('selectionchange', () => {
  const nodes = figma.currentPage.selection.map((node) => ({
    id: node.id,
    name: node.name,
    type: node.type,
  }));
  figma.ui.postMessage({ type: 'selection', nodes });
  if (eventSubscriptions.selectionchange) {
    figma.ui.postMessage({
      type: 'event',
      eventType: 'selectionchange',
      data: { nodes },
    });
  }
});

figma.on('currentpagechange', () => {
  if (eventSubscriptions.currentpagechange) {
    const page = figma.currentPage;
    figma.ui.postMessage({
      type: 'event',
      eventType: 'currentpagechange',
      data: {
        id: page.id,
        name: page.name,
      },
    });
  }
});

figma.on('stylechange', (event) => {
  if (eventSubscriptions.stylechange) {
    figma.ui.postMessage({
      type: 'event',
      eventType: 'stylechange',
      data: {
        changes: event.styleChanges.map((change) => ({
          type: change.type,
          id: change.id,
        })),
      },
    });
  }
});

// documentchange requires loadAllPagesAsync first
(async () => {
  await figma.loadAllPagesAsync();
  figma.on('documentchange', (event) => {
    if (eventSubscriptions.documentchange) {
      figma.ui.postMessage({
        type: 'event',
        eventType: 'documentchange',
        data: {
          changes: event.documentChanges.map((change) => {
            const result: { type: string; id: string; properties?: string[] } = {
              type: change.type,
              id: change.id,
            };
            if (change.type === 'PROPERTY_CHANGE') {
              result.properties = change.properties;
            }
            return result;
          }),
        },
      });
    }
  });
})();

figma.ui.onmessage = async (msg: { type: string; message?: string; data?: CommandMessage }) => {
  switch (msg.type) {
    case 'command':
      if (msg.data) {
        await scheduleCommand(msg.data);
      }
      break;
    case 'notify':
      if (msg.message) {
        figma.notify(msg.message);
      }
      break;
  }
};
