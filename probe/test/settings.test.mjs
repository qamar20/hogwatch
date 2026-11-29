import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const settingsFile = join(repoRoot, 'probe', 'settings.local.json');

const EVENTS = [
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PermissionRequest', 'PermissionDenied', 'Notification', 'SubagentStart', 'SubagentStop', 'TaskCreated',
  'TaskCompleted', 'Stop', 'StopFailure',
];
const TOOL_EVENTS = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied'];

const load = () => JSON.parse(readFileSync(settingsFile, 'utf8'));

test('registers recorder (sync) and forwarder (async) on every event', () => {
  const s = load();
  assert.deepEqual(Object.keys(s.hooks).sort(), [...EVENTS].sort());
  for (const e of EVENTS) {
    const hooks = s.hooks[e].flatMap((g) => g.hooks);
    assert.ok(
      hooks.some((h) => h.type === 'command' && h.command.includes('probe/record.mjs') && !h.async),
      `${e}: recorder`,
    );
    assert.ok(
      hooks.some((h) => h.type === 'command' && h.command.includes('hook/forward.mjs') && h.async === true),
      `${e}: forwarder`,
    );
  }
});

test('matches every tool on tool events and uses no matcher elsewhere', () => {
  const s = load();
  for (const e of EVENTS) {
    for (const group of s.hooks[e]) {
      if (TOOL_EVENTS.includes(e)) assert.equal(group.matcher, '*', e);
      else assert.equal(group.matcher, undefined, e);
    }
  }
});

test('each configured command runs from another cwd and exits 0 silently', () => {
  const s = load();
  const commands = new Set(EVENTS.flatMap((e) => s.hooks[e].flatMap((g) => g.hooks.map((h) => h.command))));
  assert.equal(commands.size, 2);
  const out = join(mkdtempSync(join(tmpdir(), 'hw-set-')), 'events.jsonl');
  for (const cmd of commands) {
    const r = spawnSync('sh', ['-c', cmd], {
      cwd: tmpdir(),
      env: { ...process.env, CLAUDE_PROJECT_DIR: repoRoot, HOGWATCH_PROBE_OUT: out, HOGWATCH_PORT: '1' },
      input: '{"hook_event_name":"Stop"}',
    });
    assert.equal(r.status, 0, cmd);
    assert.equal(r.stdout.length + r.stderr.length, 0, cmd);
  }
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).payload.hook_event_name, 'Stop');
});
