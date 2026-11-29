import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { readRecording, replayFile } from '../src/replay';
import { startServer } from '../src/server';
import { FIXTURE_SESSION, fold, loadFixture } from './helpers';

type Srv = Awaited<ReturnType<typeof startServer>>;
let srv: Srv | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});
const boot = async () => {
  srv = await startServer({ port: 0, logDir: join(mkdtempSync(join(tmpdir(), 'hw-rep-')), 'log'), debounceMs: 10 });
  return srv;
};
const tempFile = (content: string) => {
  const file = join(mkdtempSync(join(tmpdir(), 'hw-rep-')), 'rec.jsonl');
  writeFileSync(file, content);
  return file;
};
const FIXTURE = new URL('../../fixtures/probe-session.jsonl', import.meta.url).pathname;

test('reads both recording formats and skips junk lines', () => {
  const file = tempFile(
    [
      JSON.stringify({ receivedAt: 1, payload: { hook_event_name: 'SessionStart', session_id: 's1' } }),
      '',
      '{broken',
      JSON.stringify({ receivedAt: 2 }),
      JSON.stringify({ seq: 7, receivedAt: 3, payload: { hook_event_name: 'Stop', session_id: 's1' } }),
    ].join('\n'),
  );
  expect(readRecording(file).map((r) => [r.receivedAt, r.payload.hook_event_name])).toEqual([
    [1, 'SessionStart'],
    [3, 'Stop'],
  ]);
});

test('replaying the fixture at speed 0 yields the same workers as folding it', async () => {
  const s = await boot();
  expect(await replayFile(FIXTURE, { url: s.url, speed: 0 })).toBe(64);
  const pick = (w: { name: string; id: string; assignment?: string; status: string; parentId?: string }) => [
    w.name,
    w.id,
    w.assignment,
    w.status,
    w.parentId,
  ];
  const live = s.getState().sessions[FIXTURE_SESSION];
  const folded = fold(loadFixture()).sessions[FIXTURE_SESSION];
  expect(live.workers.map(pick)).toEqual(folded.workers.map(pick));
  expect(live.status).toBe('ended');
});

test('waits gap/speed between events', async () => {
  const s = await boot();
  const file = tempFile(
    [
      JSON.stringify({ receivedAt: 1_000, payload: { hook_event_name: 'SessionStart', session_id: 's1' } }),
      JSON.stringify({ receivedAt: 2_000, payload: { hook_event_name: 'Stop', session_id: 's1' } }),
    ].join('\n'),
  );
  const started = Date.now();
  expect(await replayFile(file, { url: s.url, speed: 10 })).toBe(2);
  const took = Date.now() - started;
  // 1000 ms of recorded gap at speed 10 is ~100 ms. The upper bound only has to tell that apart from
  // an undivided 1000 ms wait; anything tighter also measures HTTP and a busy parallel test run.
  expect(took).toBeGreaterThanOrEqual(90);
  expect(took).toBeLessThan(900);
});

test('caps a long gap at 5 seconds', async () => {
  const s = await boot();
  const file = tempFile(
    [
      JSON.stringify({ receivedAt: 0, payload: { hook_event_name: 'SessionStart', session_id: 's1' } }),
      JSON.stringify({ receivedAt: 600_000, payload: { hook_event_name: 'Stop', session_id: 's1' } }),
    ].join('\n'),
  );
  const started = Date.now();
  await replayFile(file, { url: s.url, speed: 100 }); // 600 s gap / 100 = 6 s, capped at 5 s
  const took = Date.now() - started;
  expect(took).toBeGreaterThanOrEqual(4_900);
  expect(took).toBeLessThan(5_600);
}, 10_000);

test('rejects when no server is listening', async () => {
  await expect(replayFile(FIXTURE, { url: 'http://127.0.0.1:1', speed: 0 })).rejects.toThrow();
});

test("sessionId replaces every payload's session id", async () => {
  const s = await boot();
  await replayFile(FIXTURE, { url: s.url, speed: 0, sessionId: 'demo-1' });
  const sessions = s.getState().sessions;
  expect(sessions['demo-1']?.workers).toHaveLength(5);
  expect(sessions[FIXTURE_SESSION]).toBeUndefined();
});
