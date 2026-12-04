import { config } from '../config/index.ts';
import { getWebSocketUrl, RELAY_CLIENT_PATH, RELAY_IDENTITY } from './websocket.ts';

export const MANAGED_RELAY_ARG = '--managed-relay';
export const MANAGED_RELAY_IDLE_MS = 10000;
const startupTimeoutMs = 5000;

export function isLoopbackRelay(): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(config.socketHost.toLowerCase());
}

async function isRelayRunning(url: string): Promise<boolean> {
  const matches = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(300) })
    .then(async (response) => response.ok && (await response.text()) === RELAY_IDENTITY)
    .catch(() => undefined);

  if (matches === false) throw new Error(`A different HTTP service is listening at ${url}.`);
  return matches === true;
}

export async function ensureRelay(): Promise<void> {
  if (config.socketPort === 0)
    throw new Error('Automatic relay requires a fixed FIGMA_WS_PORT. Use --mode=all for port 0.');

  const url = getWebSocketUrl().replace(/^ws:/, 'http:') + RELAY_CLIENT_PATH;
  if (await isRelayRunning(url)) return;
  if (!isLoopbackRelay()) throw new Error(`No Figma Pilot relay found at ${url}. Start the relay on that host.`);

  const sourceEntry = Bun.isStandaloneExecutable || Bun.main.startsWith('/$bunfs/') ? [] : [Bun.main];
  const start = process.argv[2] === 'start' ? ['start'] : [];
  Bun.spawn([process.execPath, ...sourceEntry, ...start, '--mode=ws', MANAGED_RELAY_ARG], {
    detached: true,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  }).unref();

  const deadline = Date.now() + startupTimeoutMs;
  do {
    await Bun.sleep(50);
    if (await isRelayRunning(url)) return;
  } while (Date.now() < deadline);

  throw new Error(`Could not start a Figma Pilot relay at ${url}.`);
}
