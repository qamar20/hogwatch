// hogwatch start [--port N] [--no-open]
// hogwatch install | uninstall
// hogwatch demo [--port N] [--speed N] [--no-open] [--no-build]
// hogwatch serve [--port N] [--no-open]
// hogwatch replay <file> [--speed N] [--port N]
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installHooks, settingsPath, uninstallHooks, type ChangeResult } from './install';
import { openBrowser } from './open';
import { replayFile } from './replay';
import { startServer } from './server';

const root = fileURLToPath(new URL('../..', import.meta.url));
const USAGE = 'usage: hogwatch start | install | uninstall | demo | serve | replay <file>';

const [command, ...args] = process.argv.slice(2);

function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const numberFlag = (name: string): number | undefined => {
  const value = flag(name);
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const defaultPort = () => Number(process.env.HOGWATCH_PORT || 4711);

function build(): void {
  const vite = join(root, 'node_modules', '.bin', 'vite');
  const r = spawnSync(vite, ['build', '--config', join(root, 'client', 'vite.config.ts')], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('could not build the client');
    process.exit(1);
  }
}

function stopOnSignal(server: { close(): Promise<void> }): void {
  const stop = () => server.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function serve(): Promise<void> {
  const server = await startServer({ port: numberFlag('port') });
  console.log(`HogWatch listening on ${server.url}`);
  if (!args.includes('--no-open')) openBrowser(server.url);
  stopOnSignal(server);
}

async function replay(): Promise<void> {
  const file = args[0];
  if (!file || file.startsWith('--')) {
    console.error('usage: hogwatch replay <file> [--speed N] [--port N]');
    process.exit(2);
  }
  const url = `http://127.0.0.1:${numberFlag('port') ?? defaultPort()}`;
  try {
    const sent = await replayFile(file, { url, speed: numberFlag('speed') ?? 1 });
    console.log(`replayed ${sent} events`);
  } catch (error) {
    console.error(`could not reach HogWatch at ${url}: ${(error as Error).message}`);
    process.exit(1);
  }
}

function report(result: ChangeResult, verb: 'installed' | 'removed'): void {
  if (result.status === 'invalid') {
    console.error(`Cannot change ${result.path}: ${result.error}. Nothing was changed.`);
    process.exit(1);
  }
  if (result.status === 'unchanged') {
    console.log(
      verb === 'installed'
        ? `HogWatch hooks are already installed in ${result.path}.`
        : `HogWatch hooks are not installed in ${result.path}.`,
    );
  } else {
    console.log(verb === 'installed' ? `HogWatch hooks installed in ${result.path}.` : `HogWatch hooks removed from ${result.path}.`);
    if (result.backup) console.log(`Backup: ${result.backup}`);
    if (verb === 'installed') console.log('Restart any running Claude Code sessions to pick them up.');
  }
  if (verb === 'installed' && result.hooksDisabled) {
    console.log('Note: "disableAllHooks" is set, so Claude Code will not run any hooks.');
  }
}

async function demo(): Promise<void> {
  if (!args.includes('--no-build')) build();
  const port = numberFlag('port') ?? defaultPort();
  let url = `http://127.0.0.1:${port}`;
  let ours: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    ours = await startServer({ port });
    url = ours.url;
    console.log(`HogWatch listening on ${url}`);
    stopOnSignal(ours);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    console.log(`HogWatch is already running on port ${port}; replaying into it.`);
  }
  if (!args.includes('--no-open')) openBrowser(url);
  try {
    const sent = await replayFile(join(root, 'fixtures', 'probe-session.jsonl'), {
      url,
      speed: numberFlag('speed') ?? 1,
      sessionId: `demo-${Date.now()}`,
    });
    console.log(`replayed ${sent} events`);
  } catch (error) {
    console.error(`could not reach HogWatch at ${url}: ${(error as Error).message}`);
    process.exit(1);
  }
  if (!ours) process.exit(0);
}

const fail = (what: string) => (error: unknown) => {
  console.error(`could not ${what}: ${(error as Error).message}`);
  process.exit(1);
};

const forwardPath = join(root, 'hook', 'forward.mjs');

switch (command) {
  case 'start':
    build();
    serve().catch(fail('start HogWatch'));
    break;
  case 'serve':
    serve().catch(fail('start HogWatch'));
    break;
  case 'replay':
    void replay();
    break;
  case 'demo':
    demo().catch(fail('run the demo'));
    break;
  case 'install':
    try {
      report(installHooks({ path: settingsPath(), forwardPath }), 'installed');
    } catch (error) {
      fail('install HogWatch hooks')(error);
    }
    break;
  case 'uninstall':
    try {
      report(uninstallHooks({ path: settingsPath() }), 'removed');
    } catch (error) {
      fail('remove HogWatch hooks')(error);
    }
    break;
  default:
    console.error(USAGE);
    process.exit(2);
}
