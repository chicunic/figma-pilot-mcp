import type { FigmaResponse } from '../types/index.ts';
import { createError, ErrorCode, FigmaPilotError, InFlightRequestError, parsePluginError } from '../utils/errors.ts';
import { isReadCommand } from './catalog.ts';

export type SendCommand = (command: string, params: Record<string, unknown>) => Promise<FigmaResponse>;

const writeFields: Readonly<Record<string, string[]>> = {
  set_corner_radius: ['cornerRadius'],
  set_individual_corner_radius: ['cornerRadius'],
  set_name: ['name'],
  move_node: ['x', 'y'],
  resize_node: ['width', 'height'],
  set_rotation: ['rotation'],
  set_opacity: ['opacity'],
  set_visible: ['visible'],
  set_locked: ['locked'],
  set_text_content: ['characters'],
};

function writeReadback(command: string, params: Record<string, unknown>) {
  if (typeof params.nodeId === 'string') {
    const fields = writeFields[command] ?? ['name', 'type'];
    return {
      command: 'get_node',
      params: { nodeId: params.nodeId, fields: ['id', ...fields], includeCornerDetails: true },
    };
  }
  const tree = command === 'create_node_tree' && params.tree && typeof params.tree === 'object' ? params.tree : params;
  if (command.startsWith('create_') && 'name' in tree && typeof tree.name === 'string' && tree.name) {
    return {
      command: 'find_nodes',
      params: { name: tree.name, parentId: params.parentId, limit: 20, fields: ['id', 'name', 'type'] },
    };
  }
}

export function commandFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error instanceof FigmaPilotError ? error.code : parsePluginError(message).code;
  return {
    code: code === ErrorCode.INVALID_NODE_TYPE ? 'UNSUPPORTED_NODE_TYPE' : ErrorCode[code],
    message,
    ...(error instanceof FigmaPilotError && code === ErrorCode.WRITE_OUTCOME_UNKNOWN ? error.details : {}),
  };
}

export async function request(
  send: SendCommand,
  command: string,
  params: Record<string, unknown> = {},
): Promise<unknown> {
  const response = await dispatchCommand(send, command, params);
  if (!response.success) throw parsePluginError(response.error || 'Unknown error');
  return response.result;
}

export async function dispatchCommand(
  send: SendCommand,
  command: string,
  params: Record<string, unknown>,
): Promise<FigmaResponse> {
  try {
    return await send(command, params);
  } catch (error) {
    if (!(error instanceof InFlightRequestError) || isReadCommand(command)) throw error;

    const readback = writeReadback(command, params);
    let details: Record<string, unknown> | undefined;
    if (readback) {
      try {
        details = { observed: await request(send, readback.command, readback.params) };
      } catch (readError) {
        details = { readbackError: commandFailure(readError).message };
      }
    }
    throw createError(
      ErrorCode.WRITE_OUTCOME_UNKNOWN,
      `${error.message} Write outcome is unknown. Inspect the canvas before retrying.`,
      details,
    );
  }
}
