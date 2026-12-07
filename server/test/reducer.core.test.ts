import { expect, test } from 'vitest';
import { createState, reduce } from '../src/reducer';
import { deepFreeze, ev, fold } from './helpers';

const start = (extra = {}) => ev({ hook_event_name: 'SessionStart', cwd: '~/dev/hogwatch', model: 'claude-opus-5-5', ...extra });
const pre = (id: string, tool = 'Bash', extra = {}) =>
  ev({ hook_event_name: 'PreToolUse', tool_name: tool, tool_use_id: id, tool_input: { command: `run ${id}` }, ...extra });
const post = (id: string, tool = 'Bash', extra = {}) =>
  ev({ hook_event_name: 'PostToolUse', tool_name: tool, tool_use_id: id, tool_input: {}, duration_ms: 42, ...extra });

test('creates the session and foreman on SessionStart', () => {
  const s = fold([start()]).sessions.s1;
  expect(s.projectName).toBe('hogwatch');
  expect(s.cwd).toBe('~/dev/hogwatch');
  expect(s.model).toBe('claude-opus-5-5');
  expect(s.status).toBe('active');
  expect(s.foreman).toMatchObject({ id: 'main:s1', kind: 'foreman', type: 'main', name: 'Foreman', status: 'idle' });
  expect(s.workers).toEqual([]);
});

test('creates the session on first sight of any event', () => {
  const s = fold([pre('t1', 'Bash', { cwd: '/tmp/proj' })]).sessions.s1;
  expect(s.projectName).toBe('proj');
  expect(s.foreman.status).toBe('tool');
  expect(s.foreman.currentTool).toBe('Bash');
});

test('does not mutate the input state', () => {
  const state = deepFreeze(fold([start()]));
  const next = reduce(state, pre('t1'));
  expect(next).not.toBe(state);
  expect(state.sessions.s1.foreman.toolHistory).toEqual([]);
});

test('returns the same state object for an event that changes nothing', () => {
  const state = fold([start()]);
  expect(reduce(state, ev({ hook_event_name: 'Notification', notification_type: 'permission_prompt' }))).toBe(state);
  expect(reduce(state, ev({ hook_event_name: 'SomethingNew' }))).toBe(state);
});

test('tracks a tool call from Pre to Post', () => {
  const mid = fold([start(), pre('t1')]).sessions.s1.foreman;
  expect(mid.status).toBe('tool');
  expect(mid.currentTool).toBe('Bash');
  expect(mid.toolHistory[0]).toMatchObject({ toolUseId: 't1', name: 'Bash', inputSummary: 'run t1' });
  const end = fold([start(), pre('t1'), post('t1')]).sessions.s1.foreman;
  expect(end.status).toBe('thinking');
  expect(end.currentTool).toBeUndefined();
  expect(end.toolHistory[0]).toMatchObject({ outcome: 'ok', durationMs: 42 });
});

test('keeps the agent in tool while parallel calls are open', () => {
  const opened = [start(), pre('a', 'Agent'), pre('b', 'Agent'), pre('c', 'Agent')];
  expect(fold([...opened, post('a', 'Agent')]).sessions.s1.foreman.status).toBe('tool');
  expect(fold([...opened, post('a', 'Agent'), post('b', 'Agent'), post('c', 'Agent')]).sessions.s1.foreman.status).toBe(
    'thinking',
  );
});

test('records a PostToolUse that arrives before its PreToolUse once, closed', () => {
  const f = fold([start(), post('t1'), pre('t1')]).sessions.s1.foreman;
  expect(f.toolHistory).toHaveLength(1);
  expect(f.toolHistory[0].outcome).toBe('ok');
  expect(f.status).toBe('thinking');
});

test('marks failures and denials', () => {
  const f = fold([
    start(),
    pre('t1'),
    ev({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: 't1', error: 'Exit code 1' }),
    pre('t2', 'Write'),
    ev({ hook_event_name: 'PermissionDenied', tool_name: 'Write', tool_use_id: 't2' }),
  ]).sessions.s1.foreman;
  expect(f.toolHistory.map((c) => c.outcome)).toEqual(['failed', 'denied']);
  expect(f.status).toBe('thinking');
});

test('adds Write and Edit paths to filesTouched once', () => {
  const f = fold([
    start(),
    pre('w1', 'Write'),
    post('w1', 'Write', { tool_input: { file_path: 'a.txt' } }),
    post('e1', 'Edit', { tool_input: { file_path: 'a.txt' } }),
    post('e2', 'Edit', { tool_input: { file_path: 'b.txt' } }),
    post('r1', 'Read', { tool_input: { file_path: 'c.txt' } }),
  ]).sessions.s1.foreman;
  expect(f.filesTouched).toEqual(['a.txt', 'b.txt']);
});

test('waits on PermissionRequest until the next Post for that agent', () => {
  const asked = [start(), pre('w1', 'Write'), ev({ hook_event_name: 'PermissionRequest', tool_name: 'Write' })];
  const s = fold(asked).sessions.s1;
  expect(s.foreman.status).toBe('waiting');
  expect(s.feed[0]).toMatchObject({ kind: 'waiting', agentId: 'main:s1', text: 'needs permission: Write' });
  expect(s.foreman.permissionCheck).toBeUndefined();
  expect(fold([...asked, post('w1', 'Write')]).sessions.s1.foreman.status).toBe('thinking');
});

test('UserPromptSubmit sets the foreman thinking', () => {
  expect(fold([start(), ev({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' })]).sessions.s1.foreman.status).toBe(
    'thinking',
  );
});

test('Stop idles the foreman and keeps its last message', () => {
  const f = fold([start(), ev({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }), ev({ hook_event_name: 'Stop', last_assistant_message: 'done' })])
    .sessions.s1.foreman;
  expect(f.status).toBe('idle');
  expect(f.finalReport).toBe('done');
});

test('StopFailure fails the foreman with the error', () => {
  const f = fold([start(), ev({ hook_event_name: 'StopFailure', error: 'overloaded' })]).sessions.s1.foreman;
  expect(f.status).toBe('failed');
  expect(f.error).toBe('overloaded');
});

test('SessionEnd ends the session and later events return the same state', () => {
  const ended = fold([start(), ev({ hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' }, 5_000)]);
  expect(ended.sessions.s1.status).toBe('ended');
  expect(ended.sessions.s1.endedAt).toBe(5_000);
  expect(reduce(ended, pre('late'))).toBe(ended);
});

test('updates lastEventAt on events that change the session', () => {
  expect(fold([start(), pre('t1', 'Bash', {})].map((e, i) => ({ ...e, receivedAt: 100 + i }))).sessions.s1.lastEventAt).toBe(101);
});

test('caps tool history and feed at 500', () => {
  const events = [start()];
  for (let i = 0; i < 600; i++) events.push(pre(`t${i}`), post(`t${i}`));
  const f = fold(events).sessions.s1.foreman;
  expect(f.toolHistory).toHaveLength(500);
  expect(f.toolHistory[0].toolUseId).toBe('t100');

  const asks = [start()];
  for (let i = 0; i < 600; i++) asks.push(ev({ hook_event_name: 'PermissionRequest', tool_name: 'Bash' }));
  expect(fold(asks).sessions.s1.feed).toHaveLength(500);
});

test('ignores payloads without session_id or hook_event_name', () => {
  const state = createState();
  expect(reduce(state, { seq: 1, receivedAt: 1, payload: { hook_event_name: 'Stop' } as never })).toBe(state);
  expect(reduce(state, { seq: 2, receivedAt: 2, payload: { session_id: 's1' } as never })).toBe(state);
});

// --- final-review fixes ---

test('session ids that name Object built-ins are ordinary sessions', () => {
  for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const state = fold([ev({ hook_event_name: 'SessionStart', session_id: id, cwd: '/tmp/x' })]);
    expect(Object.hasOwn(state.sessions, id)).toBe(true);
    expect(state.sessions[id].foreman.id).toBe(`main:${id}`);
  }
});

test('a deeply nested tool input does not throw', () => {
  const deep = JSON.parse('['.repeat(200_000) + ']'.repeat(200_000));
  const state = fold([start(), ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'd1', tool_input: { x: deep } })]);
  expect(state.sessions.s1.foreman.toolHistory).toHaveLength(1);
});

test('a PermissionRequest that arrives before its PreToolUse keeps the agent waiting until the Post', () => {
  const asked = [start(), ev({ hook_event_name: 'PermissionRequest', tool_name: 'Write' }), pre('w1', 'Write')];
  expect(fold(asked).sessions.s1.foreman.status).toBe('waiting');
  expect(fold([...asked, post('w1', 'Write')]).sessions.s1.foreman.status).toBe('thinking');
});

test('a parallel call finishing does not clear a pending permission for another tool', () => {
  const events = [start(), pre('r1', 'Read'), pre('w1', 'Write'), ev({ hook_event_name: 'PermissionRequest', tool_name: 'Write' })];
  expect(fold([...events, post('r1', 'Read')]).sessions.s1.foreman.status).toBe('waiting');
  expect(fold([...events, post('r1', 'Read'), post('w1', 'Write')]).sessions.s1.foreman.status).toBe('thinking');
});

test('a PermissionDenied without tool_use_id still ends the wait', () => {
  const f = fold([
    start(),
    pre('w1', 'Write'),
    ev({ hook_event_name: 'PermissionRequest', tool_name: 'Write' }),
    ev({ hook_event_name: 'PermissionDenied', tool_name: 'Write' }),
  ]).sessions.s1.foreman;
  expect(f.status).not.toBe('waiting');
});

test('a Stop from an earlier turn does not idle the foreman', () => {
  const turns = [
    start(),
    ev({ hook_event_name: 'UserPromptSubmit', prompt: 'first', prompt_id: 'p1' }),
    ev({ hook_event_name: 'UserPromptSubmit', prompt: 'second', prompt_id: 'p2' }),
  ];
  expect(fold([...turns, ev({ hook_event_name: 'Stop', prompt_id: 'p1' })]).sessions.s1.foreman.status).toBe('thinking');
  expect(fold([...turns, ev({ hook_event_name: 'Stop', prompt_id: 'p2' })]).sessions.s1.foreman.status).toBe('idle');
});

test('SessionStart reopens an ended session (claude --resume)', () => {
  const s = fold([start(), ev({ hook_event_name: 'SessionEnd' }), start({ source: 'resume' }), pre('t1')]).sessions.s1;
  expect(s.status).toBe('active');
  expect(s.endedAt).toBeUndefined();
  expect(s.foreman.status).toBe('tool');
});

test('statusSince starts at creation and moves only when the status changes', () => {
  const s0 = ev({ hook_event_name: 'SessionStart', cwd: '/x' }, 100);
  const ups = ev({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }, 200);
  const p1 = ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'a', tool_input: {} }, 300);
  const p2 = ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'b', tool_input: {} }, 400);
  const q1 = ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'a', tool_input: {} }, 450);
  const q2 = ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b', tool_input: {} }, 500);
  const at = (events: ReturnType<typeof ev>[]) => fold(events).sessions.s1.foreman.statusSince;
  expect(at([s0])).toBe(100);
  expect(at([s0, ups])).toBe(200);
  expect(at([s0, ups, p1])).toBe(300);
  expect(at([s0, ups, p1, p2])).toBe(300);
  expect(at([s0, ups, p1, p2, q1])).toBe(300);
  expect(at([s0, ups, p1, p2, q1, q2])).toBe(500);
});

// Auto mode: Claude Code sends PermissionRequest for every call its auto check reviews; most are approved
// without asking. Only a permission_prompt Notification means the user actually sees a prompt.
const autoAsk = (tool: string, extra = {}) => ev({ hook_event_name: 'PermissionRequest', tool_name: tool, permission_mode: 'auto', ...extra });
const prompted = () => ev({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' });

test('in auto mode a PermissionRequest alone is not a wait: the tool keeps running, no feed line', () => {
  const s = fold([start(), pre('b1', 'Bash'), autoAsk('Bash')]).sessions.s1;
  expect(s.foreman.status).toBe('tool');
  expect(s.foreman.waitingFor).toBeUndefined();
  expect(s.feed).toEqual([]);
});

test('in auto mode a permission_prompt Notification turns the pending request into a wait until the tool ends', () => {
  const asked = [start(), pre('b1', 'Bash'), autoAsk('Bash'), prompted()];
  const s = fold(asked).sessions.s1;
  expect(s.foreman.status).toBe('waiting');
  expect(s.foreman.waitingFor).toBe('Bash');
  // Claude Code sends this notification 6 s after any unresolved request, prompted or still being checked.
  expect(s.foreman.permissionCheck).toBe(true);
  expect(s.feed).toEqual([expect.objectContaining({ kind: 'checking', agentId: 'main:s1', text: 'permission check: Bash' })]);
  const done = fold([...asked, post('b1', 'Bash')]).sessions.s1.foreman;
  expect(done.status).toBe('thinking');
  expect(done.permissionCheck).toBeUndefined();
});

test('a permission_prompt Notification after the auto-approved tool has ended changes nothing', () => {
  const state = fold([start(), pre('b1', 'Bash'), autoAsk('Bash'), post('b1', 'Bash')]);
  expect(reduce(state, prompted())).toBe(state);
});

test('a subagent with a pending auto-mode request waits when the prompt notification comes (it carries no agent id)', () => {
  const s = fold([
    start(),
    ev({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }),
    pre('r1', 'Edit', { agent_id: 'a1' }),
    autoAsk('Edit', { agent_id: 'a1' }),
    prompted(),
  ]).sessions.s1;
  const w = s.workers.find((x) => x.id === 'a1')!;
  expect(w.status).toBe('waiting');
  expect(w.waitingFor).toBe('Edit');
  expect(w.permissionCheck).toBe(true);
  expect(s.foreman.status).not.toBe('waiting');
});
