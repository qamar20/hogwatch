import { expect, test } from 'vitest';
import { ev, fold } from './helpers';

const session = () => ev({ hook_event_name: 'SessionStart', cwd: '~/dev/x' });
const launch = (toolUseId: string, type: string, description: string, extra = {}) =>
  ev({
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_use_id: toolUseId,
    tool_input: { description, prompt: `do: ${description}`, subagent_type: type },
    ...extra,
  });
const launched = (toolUseId: string, agentId: string, extra = {}) =>
  ev({
    hook_event_name: 'PostToolUse',
    tool_name: 'Agent',
    tool_use_id: toolUseId,
    tool_response: { isAsync: true, status: 'async_launched', agentId },
    ...extra,
  });
const start = (agentId: string, type = 'Explore') => ev({ hook_event_name: 'SubagentStart', agent_id: agentId, agent_type: type });
const stop = (agentId: string, type = 'Explore', msg = 'report') =>
  ev({
    hook_event_name: 'SubagentStop',
    agent_id: agentId,
    agent_type: type,
    last_assistant_message: msg,
    agent_transcript_path: `~/.claude/x/subagents/agent-${agentId}.jsonl`,
  });
const notify = (agentId: string, status = 'completed') =>
  ev({
    hook_event_name: 'UserPromptSubmit',
    prompt: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>t</tool-use-id>\n<status>${status}</status>\n</task-notification>`,
  });

test('names workers in order of SubagentStart', () => {
  const s = fold([session(), start('a1'), start('a2', 'Plan')]).sessions.s1;
  expect(s.workers.map((w) => [w.name, w.type, w.status])).toEqual([
    ['Agent 1', 'Explore', 'thinking'],
    ['Agent 2', 'Plan', 'thinking'],
  ]);
  expect(s.buildings.map((b) => [b.id, b.district, b.label, b.state])).toEqual([
    ['a1', 'Explore', 'Explore', 'scaffold'],
    ['a2', 'Plan', 'Plan', 'scaffold'],
  ]);
});

test('links by agentId when the launch confirmation comes first', () => {
  const s = fold([session(), launch('d1', 'Explore', 'Summarize docs directory'), launched('d1', 'a1'), start('a1')]).sessions.s1;
  expect(s.workers[0]).toMatchObject({
    assignment: 'Summarize docs directory',
    prompt: 'do: Summarize docs directory',
    dispatchToolUseId: 'd1',
  });
  expect(s.workers[0].parentId).toBeUndefined();
  expect(s.buildings[0].label).toBe('Summarize docs directory');
  expect(s.feed.filter((f) => f.kind === 'joined').map((f) => f.text)).toEqual(['joined as Explore: Summarize docs directory']);
});

test('links by agentId when SubagentStart comes first', () => {
  const before = fold([session(), launch('d1', 'Explore', 'Summarize docs directory'), start('a1')]).sessions.s1;
  expect(before.buildings[0].label).toBe('Explore');
  expect(before.feed.map((f) => f.text)).toEqual(['joined as Explore']);
  const after = fold([session(), launch('d1', 'Explore', 'Summarize docs directory'), start('a1'), launched('d1', 'a1')]).sessions.s1;
  expect(after.workers[0].assignment).toBe('Summarize docs directory');
  expect(after.buildings[0].label).toBe('Summarize docs directory');
  expect(after.feed.filter((f) => f.kind === 'joined').map((f) => f.text)).toEqual(['joined as Explore: Summarize docs directory']);
});

test('does not match by type', () => {
  const s = fold([
    session(),
    launch('d1', 'Explore', 'first'),
    launch('d2', 'Explore', 'second'),
    start('a1'),
    start('a2'),
    launched('d2', 'a1'),
    launched('d1', 'a2'),
  ]).sessions.s1;
  expect(s.workers.map((w) => [w.id, w.assignment])).toEqual([
    ['a1', 'second'],
    ['a2', 'first'],
  ]);
});

test('ignores a stop for an unknown agent', () => {
  const s = fold([session(), ev({ hook_event_name: 'SubagentStop', agent_id: 'zz', agent_type: '', last_assistant_message: '' })]).sessions.s1;
  expect(s.workers).toEqual([]);
  expect(s.feed).toEqual([]);
});

test('finishes a worker on SubagentStop', () => {
  const s = fold([session(), start('a1'), stop('a1', 'Explore', 'all good')]).sessions.s1;
  expect(s.workers[0]).toMatchObject({
    status: 'done',
    finalReport: 'all good',
    transcriptPath: '~/.claude/x/subagents/agent-a1.jsonl',
  });
  expect(s.workers[0].endedAt).toBeTypeOf('number');
  expect(s.buildings[0].state).toBe('built');
  expect(s.feed.at(-1)).toMatchObject({ kind: 'finished', agentId: 'a1', text: 'finished. Read the report' });
});

test('resumes a worker that starts again', () => {
  const resumed = fold([session(), start('a1'), stop('a1'), start('a1')]).sessions.s1;
  expect(resumed.workers).toHaveLength(1);
  expect(resumed.workers[0].status).toBe('thinking');
  expect(resumed.workers[0].endedAt).toBeUndefined();
  expect(resumed.buildings[0].state).toBe('scaffold');
  expect(resumed.feed.filter((f) => f.kind === 'finished')).toHaveLength(0);
  const done = fold([session(), start('a1'), stop('a1'), start('a1'), stop('a1')]).sessions.s1;
  expect(done.feed.filter((f) => f.kind === 'finished')).toHaveLength(1);
});

test('sets parentId for a nested dispatch', () => {
  const s = fold([
    session(),
    launch('d1', 'general-purpose', 'parent job'),
    launched('d1', 'a1'),
    start('a1', 'general-purpose'),
    launch('d2', 'general-purpose', 'child job', { agent_id: 'a1', agent_type: 'general-purpose' }),
    launched('d2', 'a2', { agent_id: 'a1', agent_type: 'general-purpose' }),
    start('a2', 'general-purpose'),
  ]).sessions.s1;
  expect(s.workers.map((w) => [w.id, w.parentId])).toEqual([
    ['a1', undefined],
    ['a2', 'a1'],
  ]);
  expect(s.dispatches.find((d) => d.toolUseId === 'd2')?.launchedBy).toBe('a1');
});

test('a task notification sets the foreman thinking and is idempotent when completed', () => {
  const s = fold([session(), start('a1'), stop('a1'), notify('a1')]).sessions.s1;
  expect(s.foreman.status).toBe('thinking');
  expect(s.workers[0].status).toBe('done');
  expect(s.feed.filter((f) => f.kind === 'finished')).toHaveLength(1);
});

test('a task notification with another status fails the worker', () => {
  const s = fold([session(), start('a1'), notify('a1', 'killed')]).sessions.s1;
  expect(s.workers[0].status).toBe('failed');
  expect(s.workers[0].error).toBe('killed');
  expect(s.buildings[0].state).toBe('failed');
  expect(s.feed.at(-1)).toMatchObject({ kind: 'failed', agentId: 'a1', text: 'ended: killed' });
});

test('a late tool event does not reopen a finished worker', () => {
  const s = fold([
    session(),
    start('a1'),
    ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'b1', agent_id: 'a1', tool_input: {} }),
    stop('a1'),
    ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', agent_id: 'a1', tool_input: {} }),
  ]).sessions.s1;
  expect(s.workers[0].status).toBe('done');
  expect(s.workers[0].toolHistory[0].outcome).toBe('ok');
});

test('a failed launch adds a feed item and no worker', () => {
  const s = fold([
    session(),
    launch('d1', 'Explore', 'broken job'),
    ev({ hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'd1', error: 'nope' }),
  ]).sessions.s1;
  expect(s.workers).toEqual([]);
  expect(s.feed.at(-1)).toMatchObject({ kind: 'failed', agentId: 'main:s1', text: 'could not start: broken job' });
});

test('tracks tasks', () => {
  const s = fold([
    session(),
    ev({ hook_event_name: 'TaskCreated', task_id: '1', task_subject: 'Survey' }),
    ev({ hook_event_name: 'TaskCreated', task_id: '2', task_subject: 'Write note' }),
    ev({ hook_event_name: 'TaskCompleted', task_id: '1', task_subject: 'Survey' }),
  ]).sessions.s1;
  expect(s.tasks).toEqual([
    { id: '1', subject: 'Survey', status: 'completed' },
    { id: '2', subject: 'Write note', status: 'pending' },
  ]);
});

test('a completion notice before SubagentStop gives one finished line and keeps the report', () => {
  const s = fold([session(), start('a1'), notify('a1'), stop('a1', 'Explore', 'the report')]).sessions.s1;
  expect(s.workers[0].status).toBe('done');
  expect(s.workers[0].finalReport).toBe('the report');
  expect(s.feed.filter((f) => f.kind === 'finished')).toHaveLength(1);
});

test('a worker has statusSince from SubagentStart and from each later change', () => {
  const events = [
    ev({ hook_event_name: 'SessionStart', cwd: '/x' }, 50),
    ev({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }, 100),
    ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'b1', agent_id: 'a1', tool_input: {} }, 150),
    ev({ hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'Explore', last_assistant_message: 'r' }, 300),
    ev({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' }, 400),
  ];
  const since = (n: number) => fold(events.slice(0, n)).sessions.s1.workers[0].statusSince;
  expect([since(2), since(3), since(4), since(5)]).toEqual([100, 150, 300, 400]);
});
