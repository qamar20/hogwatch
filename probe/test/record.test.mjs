import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'record.mjs');
const defaultOut = join(here, '..', 'out', 'events.jsonl');

const freshOut = () => join(mkdtempSync(join(tmpdir(), 'hw-rec-')), 'events.jsonl');
const readLines = (file) =>
  readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

const run = (input, out, opts = {}) => {
  const env = { ...process.env };
  if (out) env.HOGWATCH_PROBE_OUT = out;
  else delete env.HOGWATCH_PROBE_OUT;
  return spawnSync(process.execPath, [script], { input, env, ...opts });
};

const runAsync = (input, out) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, HOGWATCH_PROBE_OUT: out },
    });
    child.on('close', (code) => resolve(code));
    child.stdin.end(input);
  });

test('appends one JSON line per payload and prints nothing', () => {
  const out = freshOut();
  const r1 = run('{"hook_event_name":"Stop","session_id":"s1"}', out);
  const r = run('{"hook_event_name":"SessionEnd"}', out);
  for (const x of [r1, r]) {
    assert.equal(x.status, 0);
    assert.equal(x.stdout.length, 0);
    assert.equal(x.stderr.length, 0);
  }
  const lines = readLines(out);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].payload.hook_event_name, 'Stop');
  assert.equal(lines[1].payload.hook_event_name, 'SessionEnd');
  assert.equal(typeof lines[0].receivedAt, 'number');
});

test('keeps non-JSON stdin as raw', () => {
  const out = freshOut();
  const r = run('not json', out);
  const lines = readLines(out);
  assert.deepEqual(lines[0].raw, 'not json');
  assert.equal(lines[0].payload, undefined);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.length + r.stderr.length, 0);
});

test('records empty stdin as raw ""', () => {
  const out = freshOut();
  const r = run('', out);
  assert.equal(r.status, 0);
  assert.equal(readLines(out)[0].raw, '');
});

test('creates the output directory if missing', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'hw-rec-')), 'new', 'dir', 'events.jsonl');
  const r = run('{"hook_event_name":"Stop"}', out);
  assert.equal(r.status, 0);
  assert.equal(readLines(out).length, 1);
});

test('writes next to the script when run from another cwd', () => {
  const existed = existsSync(defaultOut);
  const before = existed ? readFileSync(defaultOut, 'utf8') : '';
  const marker = `cwd-test-${process.pid}-${Date.now()}`;
  const cwd = mkdtempSync(join(tmpdir(), 'hw-cwd-'));
  const r = run(JSON.stringify({ hook_event_name: 'Stop', marker }), null, { cwd });
  try {
    assert.equal(r.status, 0);
    assert.equal(existsSync(join(cwd, 'probe')), false);
    const lines = readLines(defaultOut);
    assert.equal(lines.at(-1).payload.marker, marker);
  } finally {
    // never destroy a real recording: restore what was there, or remove what we created
    if (existed) writeFileSync(defaultOut, before);
    else rmSync(defaultOut, { force: true });
  }
});

test('keeps a 5 MB payload whole', () => {
  const out = freshOut();
  const payload = { hook_event_name: 'PostToolUse', tool_response: { content: 'x'.repeat(5_000_000) } };
  const r = run(JSON.stringify(payload), out);
  assert.equal(r.status, 0);
  const lines = readLines(out);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].payload.tool_response.content.length, 5_000_000);
});

test('20 concurrent recorders leave 20 parseable lines', async () => {
  const out = freshOut();
  const codes = await Promise.all(
    [...Array(20).keys()].map((i) =>
      runAsync(JSON.stringify({ hook_event_name: 'PreToolUse', i, pad: 'y'.repeat(200_000) }), out),
    ),
  );
  assert.deepEqual(codes, Array(20).fill(0));
  const lines = readLines(out);
  assert.equal(lines.length, 20);
  assert.deepEqual(lines.map((l) => l.payload.i).sort((a, b) => a - b), [...Array(20).keys()]);
});
