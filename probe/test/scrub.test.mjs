import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scrubRecord } from '../scrub.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scrub.mjs');

test('replaces the home path everywhere', () => {
  const r = scrubRecord(
    { payload: { cwd: '/Users/q/dev/hogwatch', a: ['x /Users/q/y'] } },
    { home: '/Users/q' },
  );
  assert.equal(r.payload.cwd, '~/dev/hogwatch');
  assert.equal(r.payload.a[0], 'x ~/y');
});

test('replaces the dashed home form used in transcript paths', () => {
  const r = scrubRecord(
    { transcript_path: '/Users/q/.claude/projects/-Users-q-dev-hogwatch/abc.jsonl' },
    { home: '/Users/q' },
  );
  assert.equal(r.transcript_path, '~/.claude/projects/~-dev-hogwatch/abc.jsonl');
  assert.equal(JSON.stringify(r).includes('Users'), false);
});

test('replaces the bare username, as in ls -l owner columns', () => {
  const r = scrubRecord(
    { stdout: 'drwxr-xr-x@ 4 alice  staff  128 .\n-rw-r--r--@ 1 alice  staff  695 forward.mjs' },
    { home: '/Users/alice' },
  );
  assert.equal(r.stdout, 'drwxr-xr-x@ 4 user  staff  128 .\n-rw-r--r--@ 1 user  staff  695 forward.mjs');
});

test('leaves words that merely contain the username alone', () => {
  const r = scrubRecord({ s: 'aliceson and xalice' }, { home: '/Users/alice' });
  assert.equal(r.s, 'aliceson and xalice');
});

test('CLI --home overrides the machine home directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-scrub-'));
  const inFile = join(dir, 'in.jsonl');
  const outFile = join(dir, 'out.jsonl');
  writeFileSync(inFile, JSON.stringify({ receivedAt: 1, payload: { cwd: '/Users/q/dev/x' } }) + '\n');
  const r = spawnSync(process.execPath, [script, inFile, outFile, '--home', '/Users/q'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(readFileSync(outFile, 'utf8')).payload.cwd, '~/dev/x');
});

test('truncates long strings and says by how much', () => {
  const r = scrubRecord({ s: 'a'.repeat(2500) }, { home: '/nope' });
  assert.equal(r.s, 'a'.repeat(2000) + '…[truncated 500 chars]');
});

test('measures truncation after the home replacement', () => {
  const r = scrubRecord({ s: '/Users/q/' + 'b'.repeat(10) }, { home: '/Users/q', maxString: 5 });
  // '~/' + 10 b's = 12 chars; keeping 5 removes 7
  assert.equal(r.s, '~/bbb…[truncated 7 chars]');
});

test('redacts secret-looking keys at any depth', () => {
  const r = scrubRecord(
    { x: { API_KEY: 'k', headers: { Authorization: 'Bearer t' }, ok: 'v' } },
    { home: '/nope' },
  );
  assert.equal(r.x.API_KEY, '[redacted]');
  assert.equal(r.x.headers.Authorization, '[redacted]');
  assert.equal(r.x.ok, 'v');
});

test('keeps token counts such as context_tokens', () => {
  const r = scrubRecord({ context_tokens: 1234, access_token: 'abc' }, { home: '/nope' });
  assert.equal(r.context_tokens, 1234);
  assert.equal(r.access_token, '[redacted]');
});

test('leaves numbers, booleans and null alone and does not mutate the input', () => {
  const input = { n: 1, b: false, z: null, s: '/Users/q/x', list: [2, true, null] };
  const copy = structuredClone(input);
  const r = scrubRecord(input, { home: '/Users/q' });
  assert.deepEqual(r, { n: 1, b: false, z: null, s: '~/x', list: [2, true, null] });
  assert.deepEqual(input, copy);
});

test('CLI scrubs a file line by line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-scrub-'));
  const inFile = join(dir, 'in.jsonl');
  const outFile = join(dir, 'out.jsonl');
  writeFileSync(
    inFile,
    [
      JSON.stringify({ receivedAt: 1, payload: { password: 'p' } }),
      '{broken',
      JSON.stringify({ receivedAt: 2, payload: { s: 'c'.repeat(3000) } }),
    ].join('\n') + '\n',
  );
  const r = spawnSync(process.execPath, [script, inFile, outFile], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /\b1\b/);
  const lines = readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].payload.password, '[redacted]');
  assert.ok(lines[1].payload.s.endsWith('…[truncated 1000 chars]'));
});
