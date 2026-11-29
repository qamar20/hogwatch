import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../analyze.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'analyze.mjs');

let t = 0;
const rec = (payload) => ({ receivedAt: ++t, payload: { session_id: 's1', ...payload } });

const agentPre = (toolUseId, subagentType, extra = {}) =>
  rec({
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_use_id: toolUseId,
    tool_input: { description: 'd', prompt: 'p', subagent_type: subagentType },
    ...extra,
  });
const agentPost = (toolUseId, agentId) =>
  rec({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: toolUseId, tool_response: { agentId } });
const start = (agentId, agentType) =>
  ({ receivedAt: ++t, payload: { hook_event_name: 'SubagentStart', session_id: 's1', agent_id: agentId, agent_type: agentType } });

const session = [
  agentPre('tu1', 'Explore'),
  start('a1', 'Explore'),
  start('a2', 'Plan'),
  agentPre('tu2', 'Plan'),
  rec({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'b1', agent_id: 'a1', agent_type: 'Explore' }),
  rec({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', agent_id: 'a1', agent_type: 'Explore' }),
  agentPre('tu3', 'Explore', { agent_id: 'a1', agent_type: 'Explore' }),
  agentPost('tu1', 'a1'),
  agentPost('tu2', 'a2'),
  rec({ hook_event_name: 'SubagentStop', agent_id: 'zz', agent_type: '' }),
  rec({ hook_event_name: 'PostToolUseFailure', tool_name: 'Read', tool_use_id: 'r1', error: 'not found' }),
  rec({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'm' }),
  rec({ hook_event_name: 'PermissionRequest', tool_name: 'Write', tool_input: {} }),
  { receivedAt: ++t, raw: 'not json' },
];

test('answers the open hook questions for a synthetic session', () => {
  const f = analyze(session);
  assert.equal(f.total, session.length);
  assert.equal(f.rawLines, 1);
  assert.equal(f.eventCounts.SubagentStart, 2);
  assert.deepEqual(f.agents.find((a) => a.agentId === 'a1'), { agentId: 'a1', agentType: 'Explore', toolEvents: 3 });
  assert.equal(f.agents.find((a) => a.agentId === 'a2').toolEvents, 0);
  assert.equal(f.toolEventsWithAgentId, 3);
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu3').agentId, null);
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu1').order, 'pre-first');
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu2').order, 'start-first');
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu3').dispatchedBy, 'a1');
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu1').dispatchedBy, null);
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu1').startSeen, true);
  assert.deepEqual(f.dispatches.find((d) => d.toolUseId === 'tu1').inputKeys, ['description', 'prompt', 'subagent_type']);
  assert.equal(f.dispatches.find((d) => d.toolUseId === 'tu2').subagentType, 'Plan');
  assert.equal(f.phantomStops, 1);
  assert.deepEqual(f.toolFailures, [{ tool: 'Read', count: 1 }]);
  assert.deepEqual(f.notificationTypes, { permission_prompt: 1 });
  assert.equal(f.permissionRequests, 1);
  assert.deepEqual(f.fieldsByEvent.SubagentStart, ['agent_id', 'agent_type', 'hook_event_name', 'session_id']);
});

test('a dispatch that never returns stays unlinked', () => {
  const f = analyze([agentPre('lonely', 'Explore')]);
  assert.deepEqual(f.dispatches, [
    {
      toolUseId: 'lonely',
      subagentType: 'Explore',
      inputKeys: ['description', 'prompt', 'subagent_type'],
      agentId: null,
      startSeen: false,
      order: 'unknown',
      dispatchedBy: null,
    },
  ]);
});

test('treats the older Task tool name as a dispatch', () => {
  const f = analyze([
    rec({ hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'old', tool_input: { subagent_type: 'Explore' } }),
  ]);
  assert.equal(f.dispatches.length, 1);
  assert.equal(f.dispatches[0].toolUseId, 'old');
});

test('CLI prints findings as JSON', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'hw-an-')), 'f.jsonl');
  writeFileSync(file, session.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const r = spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  const f = JSON.parse(r.stdout);
  assert.equal(f.total, session.length);
  assert.equal(f.phantomStops, 1);
});
