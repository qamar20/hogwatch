import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import WebSocket from 'ws';
import { startServer } from '../src/server';
import type { ServerMessage } from '../src/types';

type Srv = Awaited<ReturnType<typeof startServer>>;
let srv: Srv | undefined;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await srv?.close();
  srv = undefined;
});

async function boot(opts: { debounceMs?: number; logDir?: string } = {}) {
  const logDir = opts.logDir ?? join(mkdtempSync(join(tmpdir(), 'hw-srv-')), 'log');
  srv = await startServer({ port: 0, logDir, debounceMs: opts.debounceMs ?? 20 });
  return { srv, logDir };
}

const post = (body: unknown) =>
  fetch(`${srv!.url}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const hook = (name: string, extra: Record<string, unknown> = {}) => ({
  hook_event_name: name,
  session_id: 's1',
  cwd: '~/dev/hogwatch',
  ...extra,
});

function connect(): Promise<{ ws: WebSocket; messages: ServerMessage[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${srv!.url.replace('http', 'ws')}/ws`);
    sockets.push(ws);
    const messages: ServerMessage[] = [];
    ws.on('message', (data) => {
      messages.push(JSON.parse(String(data)));
      if (messages.length === 1) resolve({ ws, messages });
    });
    ws.on('error', reject);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 1_000) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out');
    await sleep(10);
  }
}

test('binds to 127.0.0.1', async () => {
  const { srv } = await boot();
  expect(srv.url).toBe(`http://127.0.0.1:${srv.port}`);
  expect(srv.port).toBeGreaterThan(0);
});

test('answers POST /events with an empty 204 and updates state', async () => {
  await boot();
  const res = await post(hook('SessionStart', { model: 'm' }));
  expect(res.status).toBe(204);
  expect(await res.text()).toBe('');
  expect(srv!.getState().sessions.s1.model).toBe('m');
});

test('answers 204 to invalid JSON, arrays, missing session_id and a 26 MB body, then keeps serving', async () => {
  await boot();
  for (const body of ['{not json', '[1,2]', JSON.stringify({ hook_event_name: 'Stop' }), 'x'.repeat(26 * 1024 * 1024)]) {
    const res = await post(body);
    expect(res.status).toBe(204);
  }
  expect(srv!.getState().sessions).toEqual({});
  expect((await post(hook('SessionStart'))).status).toBe(204);
  expect(Object.keys(srv!.getState().sessions)).toEqual(['s1']);
});

test('logs each accepted event with seq and receivedAt', async () => {
  const { logDir } = await boot();
  await post(hook('SessionStart'));
  await post(hook('Stop'));
  const lines = readFileSync(join(logDir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(lines.map((l) => l.seq)).toEqual([1, 2]);
  expect(lines[0].receivedAt).toBeTypeOf('number');
  expect(lines[1].payload.hook_event_name).toBe('Stop');
});

test('rebuilds sessions from the saved log on start, so a restart mid-session keeps its agents', async () => {
  const logDir = join(mkdtempSync(join(tmpdir(), 'hw-srv-')), 'log');
  mkdirSync(logDir, { recursive: true });
  const line = (seq: number, name: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ seq, receivedAt: Date.now() - 1000 + seq, payload: hook(name, extra) });
  writeFileSync(join(logDir, 'events.1.jsonl'), [line(1, 'SessionStart'), line(2, 'UserPromptSubmit', { prompt: 'go' })].join('\n') + '\n');
  writeFileSync(
    join(logDir, 'events.jsonl'),
    [line(3, 'SubagentStart', { agent_id: 'a1', agent_type: 'Explore' }), '{not json', line(4, 'Stop')].join('\n') + '\n',
  );
  await boot({ logDir });
  const session = srv!.getState().sessions.s1;
  expect(session?.workers.map((w) => w.id)).toEqual(['a1']);
  // A subagent's tool call after the restart lands on the restored worker.
  await post(hook('PreToolUse', { agent_id: 'a1', tool_use_id: 't1', tool_name: 'Read', tool_input: { file_path: 'x' } }));
  expect(srv!.getState().sessions.s1.workers[0].status).toBe('tool');
  const last = readFileSync(join(logDir, 'events.jsonl'), 'utf8').trim().split('\n').pop()!;
  expect(JSON.parse(last).seq).toBe(5);
});

test('sends a snapshot on connect, newest session first', async () => {
  await boot();
  await post(hook('SessionStart'));
  await sleep(5);
  await post({ ...hook('SessionStart'), session_id: 's2' });
  const { messages } = await connect();
  expect(messages[0].type).toBe('snapshot');
  if (messages[0].type !== 'snapshot') return;
  expect(messages[0].sessions.map((s) => s.id)).toEqual(['s2', 's1']);
  expect('toolHistory' in messages[0].sessions[0].foreman).toBe(false);
});

test('pushes one debounced session message for a burst of events', async () => {
  await boot({ debounceMs: 100 });
  await post(hook('SessionStart'));
  const { messages } = await connect();
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      post(hook('PreToolUse', { tool_name: 'Bash', tool_use_id: `t${i}`, tool_input: { command: 'ls' } })),
    ),
  );
  await sleep(300);
  const updates = messages.filter((m) => m.type === 'session');
  expect(updates).toHaveLength(1);
  if (updates[0].type === 'session') expect(updates[0].session.foreman.toolCount).toBe(10);
});

test('a client that disconnects does not stop updates to others', async () => {
  await boot();
  await post(hook('SessionStart'));
  const a = await connect();
  const b = await connect();
  a.ws.terminate();
  expect((await post(hook('UserPromptSubmit', { prompt: 'hi' }))).status).toBe(204);
  await waitFor(() => b.messages.some((m) => m.type === 'session'));
  expect((await post(hook('Stop'))).status).toBe(204);
});

test('serves full agent detail and 404s unknown ids', async () => {
  await boot();
  await post(hook('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'ls' } }));
  const ok = await fetch(`${srv!.url}/api/agents/main:s1`);
  expect(ok.status).toBe(200);
  expect(ok.headers.get('content-type')).toContain('application/json');
  const agent = await ok.json();
  expect(agent.toolHistory[0]).toMatchObject({ toolUseId: 't1', name: 'Bash' });
  expect((await fetch(`${srv!.url}/api/agents/nope`)).status).toBe(404);
  expect((await fetch(`${srv!.url}/elsewhere`)).status).toBe(404);
});

// --- final-review fixes ---
import { request } from 'node:http';

function raw(path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<number>((resolve, reject) => {
    const req = request(`${srv!.url}${path}`, { method: opts.method ?? 'GET', headers: opts.headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
    req.end(opts.body);
  });
}

test('survives session ids naming Object built-ins and deep nesting, and keeps serving', async () => {
  await boot();
  for (const id of ['constructor', 'toString', '__proto__']) {
    expect((await post({ hook_event_name: 'SessionStart', session_id: id })).status).toBe(204);
  }
  const deep = '['.repeat(200_000) + ']'.repeat(200_000);
  const body = `{"hook_event_name":"PreToolUse","session_id":"s1","tool_name":"Bash","tool_use_id":"t","tool_input":{"x":${deep}}}`;
  expect((await post(body)).status).toBe(204);
  expect((await post(hook('Stop'))).status).toBe(204);
  expect(Object.hasOwn(srv!.getState().sessions, 'constructor')).toBe(true);
  expect(srv!.getState().sessions.s1).toBeDefined();
});

test('ignores events sent by web pages or with a foreign Host', async () => {
  await boot();
  const body = JSON.stringify(hook('SessionStart'));
  expect(await raw('/events', { method: 'POST', body, headers: { 'Content-Type': 'text/plain', Origin: 'https://evil.example' } })).toBe(204);
  expect(await raw('/events', { method: 'POST', body, headers: { Host: 'attacker.example' } })).toBe(204);
  expect(srv!.getState().sessions).toEqual({});
  expect(await raw('/events', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })).toBe(204);
  expect(Object.keys(srv!.getState().sessions)).toEqual(['s1']);
});

test('refuses agent detail for a foreign Host', async () => {
  await boot();
  await post(hook('SessionStart'));
  expect(await raw('/api/agents/main:s1', { headers: { Host: 'attacker.example' } })).toBe(403);
  expect(await raw('/api/agents/main:s1', { headers: { Host: `localhost:${srv!.port}` } })).toBe(200);
});

function wsStatus(headers: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${srv!.url.replace('http', 'ws')}/ws`, { headers });
    sockets.push(ws);
    ws.on('open', () => resolve(101));
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    ws.on('error', () => resolve(0));
  });
}

test('refuses WebSocket connections from other origins or hosts', async () => {
  await boot();
  expect(await wsStatus({ Origin: 'https://evil.example' })).toBe(403);
  expect(await wsStatus({ Host: 'attacker.example' })).toBe(403);
  expect(await wsStatus({ Origin: srv!.url })).toBe(101);
  expect(await wsStatus({})).toBe(101);
});
