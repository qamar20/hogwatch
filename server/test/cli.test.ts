import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = new URL('../..', import.meta.url).pathname;
const env = () => ({ ...process.env, HOGWATCH_HOME: join(mkdtempSync(join(tmpdir(), 'hw-cli-')), 'home') });

test('serve prints the listening line and accepts events', async () => {
  const child = spawn('npx', ['tsx', 'server/src/cli.ts', 'serve', '--port', '0', '--no-open'], { cwd: root, env: env() });
  try {
    const line = await new Promise<string>((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        if (out.includes('\n')) resolve(out.split('\n')[0]);
      });
      child.on('exit', (code) => reject(new Error(`exited ${code}`)));
    });
    const match = /^HogWatch listening on http:\/\/127\.0\.0\.1:(\d+)$/.exec(line);
    expect(match).not.toBeNull();
    const url = `http://127.0.0.1:${match![1]}`;
    const res = await fetch(`${url}/events`, {
      method: 'POST',
      body: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', cwd: '/tmp/x' }),
    });
    expect(res.status).toBe(204);
    expect((await fetch(`${url}/api/agents/main:s1`)).status).toBe(200);
  } finally {
    child.kill();
  }
}, 20_000);

test('replay exits 1 when no server is running', async () => {
  const child = spawn('npx', ['tsx', 'server/src/cli.ts', 'replay', 'fixtures/probe-session.jsonl', '--port', '1'], {
    cwd: root,
    env: env(),
  });
  let err = '';
  child.stderr.on('data', (d) => (err += d));
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
  expect(code).toBe(1);
  expect(err).toMatch(/could not reach HogWatch/);
}, 20_000);

const run = (args: string[], extraEnv: Record<string, string> = {}, cwd = root) =>
  new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const child = spawn('npx', ['tsx', join(root, 'server/src/cli.ts'), ...args], { cwd, env: { ...env(), ...extraEnv } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (code) => resolve({ code, out, err }));
  });

test('install then uninstall', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-cfg-'));
  const cfg = { CLAUDE_CONFIG_DIR: dir };
  const path = join(dir, 'settings.json');
  const first = await run(['install'], cfg);
  expect(first.code).toBe(0);
  expect(first.out).toContain(`HogWatch hooks installed in ${path}.`);
  expect(first.out).toContain('Restart any running Claude Code sessions');
  const hooks = JSON.parse(readFileSync(path, 'utf8')).hooks;
  expect(Object.keys(hooks)).toHaveLength(15);
  for (const groups of Object.values(hooks) as { hooks: { command: string }[] }[][]) {
    const command = groups[0].hooks[0].command;
    expect(command.endsWith('hook/forward.mjs" # hogwatch')).toBe(true);
    expect(existsSync(/"([^"]+)"/.exec(command)![1])).toBe(true);
  }
  expect((await run(['install'], cfg)).out).toContain('HogWatch hooks are already installed in');
  const removed = await run(['uninstall'], cfg);
  expect(removed.code).toBe(0);
  expect(removed.out).toContain('HogWatch hooks removed from');
  expect((await run(['uninstall'], cfg)).out).toContain('HogWatch hooks are not installed in');
}, 40_000);

test('install warns when disableAllHooks is set', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-cfg-'));
  writeFileSync(join(dir, 'settings.json'), '{"disableAllHooks":true}');
  expect((await run(['install'], { CLAUDE_CONFIG_DIR: dir })).out).toContain('Note: "disableAllHooks" is set');
}, 20_000);

test('install refuses invalid settings with exit 1', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-cfg-'));
  const path = join(dir, 'settings.json');
  writeFileSync(path, '{ nope');
  const r = await run(['install'], { CLAUDE_CONFIG_DIR: dir });
  expect(r.code).toBe(1);
  expect(r.err).toContain('not valid JSON');
  expect(readFileSync(path, 'utf8')).toBe('{ nope');
}, 20_000);

test('demo replays into a server that is already running', async () => {
  const child = spawn('npx', ['tsx', 'server/src/cli.ts', 'serve', '--port', '0', '--no-open'], { cwd: root, env: env() });
  try {
    const port = await new Promise<string>((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        const m = /127\.0\.0\.1:(\d+)/.exec(out);
        if (m) resolve(m[1]);
      });
      child.on('exit', (code) => reject(new Error(`exited ${code}`)));
    });
    const demo = await run(['demo', '--port', port, '--speed', '0', '--no-open', '--no-build']);
    expect(demo.code).toBe(0);
    expect(demo.out).toContain('replayed 64 events');
    const ids = await new Promise<string[]>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.on('message', (data) => {
        const msg = JSON.parse(String(data));
        if (msg.type === 'snapshot') {
          ws.close();
          resolve(msg.sessions.map((s: { id: string }) => s.id));
        }
      });
      ws.on('error', reject);
    });
    expect(ids.some((id) => id.startsWith('demo-'))).toBe(true);
  } finally {
    child.kill();
  }
}, 40_000);

test('the bin launcher runs the CLI from any folder', async () => {
  const r = await new Promise<{ code: number | null; err: string }>((resolve) => {
    const child = spawn('node', [join(root, 'bin/hogwatch.mjs')], { cwd: tmpdir(), env: env() });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (code) => resolve({ code, err }));
  });
  expect(r.code).toBe(2);
  expect(r.err).toContain('usage: hogwatch');
}, 20_000);

test('a file-system error during install is a message and exit 1, not a stack trace', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-cfg-'));
  writeFileSync(join(dir, 'settings.json'), '{}');
  mkdirSync(join(dir, 'settings.json.hogwatch-tmp', 'blocker'), { recursive: true });
  const r = await run(['install'], { CLAUDE_CONFIG_DIR: dir });
  expect(r.code).toBe(1);
  expect(r.err).toContain('could not install HogWatch hooks:');
  expect(r.err).not.toContain('    at ');
  expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{}');
}, 20_000);
