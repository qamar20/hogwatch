import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openEventLog } from '../src/eventLog';
import type { ReceivedEvent } from '../src/types';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'hw-log-')), 'hogwatch');
const event = (seq: number, pad = 0): ReceivedEvent => ({
  seq,
  receivedAt: 1_000 + seq,
  payload: { hook_event_name: 'Stop', session_id: 's1', pad: 'x'.repeat(pad) },
});
const lines = (file: string) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('appends one JSON line per event', () => {
  const log = openEventLog({ dir: fresh() });
  log.append(event(1));
  log.append(event(2));
  expect(lines(log.path).map((e) => e.seq)).toEqual([1, 2]);
  expect(lines(log.path)[0].payload.hook_event_name).toBe('Stop');
});

test('creates the directory 0700 and the file 0600', () => {
  const dir = fresh();
  const log = openEventLog({ dir });
  log.append(event(1));
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(statSync(log.path).mode & 0o777).toBe(0o600);
});

test('rotates to events.1.jsonl before exceeding maxBytes', () => {
  const dir = fresh();
  const log = openEventLog({ dir, maxBytes: 320 });
  for (let i = 1; i <= 3; i++) log.append(event(i, 60)); // 152 bytes each: two fit in 320, three do not
  expect(lines(join(dir, 'events.1.jsonl')).map((e) => e.seq)).toEqual([1, 2]);
  expect(lines(log.path).map((e) => e.seq)).toEqual([3]);
  expect(statSync(join(dir, 'events.1.jsonl')).mode & 0o777).toBe(0o600);
});

test('picks up the size of an existing log', () => {
  const dir = fresh();
  const first = openEventLog({ dir, maxBytes: 320 });
  first.append(event(1, 60));
  first.append(event(2, 60));
  const reopened = openEventLog({ dir, maxBytes: 320 });
  reopened.append(event(3, 60));
  expect(lines(join(dir, 'events.1.jsonl')).map((e) => e.seq)).toEqual([1, 2]);
});

test('swallows write errors', () => {
  const blocker = join(mkdtempSync(join(tmpdir(), 'hw-log-')), 'file');
  writeFileSync(blocker, 'not a directory');
  const log = openEventLog({ dir: join(blocker, 'sub') });
  expect(() => log.append(event(1))).not.toThrow();
});

test('defaults to HOGWATCH_HOME', () => {
  const dir = fresh();
  process.env.HOGWATCH_HOME = dir;
  try {
    expect(openEventLog().path).toBe(join(dir, 'events.jsonl'));
  } finally {
    delete process.env.HOGWATCH_HOME;
  }
});
