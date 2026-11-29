import { expect, test } from 'vitest';
import type { Agent, ToolCall, WireAgent } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { formatDuration, inspectorView } from '../src/state/inspector';

const full = fold(loadFixture()).sessions[FIXTURE_SESSION];
const session = toWireSession(full);
const wire = (a: Agent): WireAgent =>
  [session.foreman, ...session.workers].find((w) => w.id === a.id)!;
const w1 = full.workers[0];
const w4 = full.workers[3];
const w5 = full.workers[4];

const call = (i: number, over: Partial<ToolCall> = {}): ToolCall => ({
  toolUseId: `t${i}`,
  name: 'Bash',
  inputSummary: `call ${i}`,
  input: {},
  startedAt: i,
  durationMs: 5,
  outcome: 'ok',
  ...over,
});

test('a worker shows its type, assignment, parent and report', () => {
  const v = inspectorView(wire(w5), session, w5, w5.endedAt!);
  expect(v).toMatchObject({
    title: 'Agent 5',
    subtitle: 'general-purpose',
    launchedBy: { id: w4.id, name: 'Agent 4' },
    assignment: 'Read note file back',
    report: { heading: 'Final report', text: 'The file contains `hello`.' },
  });
  expect(v.tools).toEqual([
    { key: expect.any(String), name: 'Read', summary: expect.stringContaining('note.'), outcome: 'ok', duration: '2 ms' },
  ]);
});

test('a worker launched by the foreman says so; the foreman has no launcher', () => {
  expect(inspectorView(wire(w1), session, w1, 0).launchedBy).toEqual({ id: session.foreman.id, name: 'Foreman' });
  const f = inspectorView(session.foreman, session, full.foreman, 0);
  expect(f).toMatchObject({ title: 'Foreman', subtitle: 'Main agent', launchedBy: undefined });
  expect(f.report?.heading).toBe('Latest reply');
  expect(f.files).toEqual(['~/dev/hogwatch/probe/out/main.txt']);
});

test('status and elapsed come from the live agent, not the detail', () => {
  const detail = { ...w1, status: 'thinking' as const };
  const done = { ...wire(w1), status: 'done' as const, startedAt: 1000, endedAt: 15_500 };
  expect(inspectorView(done, session, detail, 99_000).status).toEqual({ label: 'Done', tone: 'done', elapsed: '0:14' });
  const running = { ...wire(w1), status: 'tool' as const, currentTool: 'Bash', startedAt: 0, endedAt: undefined };
  expect(inspectorView(running, session, detail, 65_000).status).toEqual({ label: 'Bash', tone: 'working', elapsed: '1:05' });
});

test('calls still running show running; denied is not failed', () => {
  const detail = {
    ...w1,
    toolHistory: [
      call(1, { outcome: undefined, durationMs: undefined }),
      call(2, { outcome: 'denied', durationMs: 1500 }),
      call(3, { outcome: 'failed', durationMs: 61_000 }),
    ],
  };
  const v = inspectorView(wire(w1), session, detail, 0);
  expect(v.tools.map((t) => t.outcome)).toEqual(['running', 'denied', 'failed']);
  expect(v.tools.map((t) => t.duration)).toEqual([undefined, '1.5 s', '1:01']);
});

test('only the newest 200 calls are listed', () => {
  const detail = { ...w1, toolHistory: Array.from({ length: 250 }, (_, i) => call(i, { toolUseId: 'same' })) };
  const v = inspectorView(wire(w1), session, detail, 0);
  expect(v.tools).toHaveLength(200);
  expect(v.hiddenTools).toBe(50);
  expect(v.tools[0].summary).toBe('call 50');
  expect(new Set(v.tools.map((t) => t.key)).size).toBe(200);
});

test('text is passed through unchanged', () => {
  const text = '<script>x</script> **b**';
  const v = inspectorView({ ...wire(w1), assignment: text }, session, { ...w1, finalReport: text }, 0);
  expect(v.report?.text).toBe(text);
  expect(v.assignment).toBe(text);
});

test('without detail there are no tools, files or report, but status still shows', () => {
  const v = inspectorView(wire(w1), session, null, 0);
  expect(v).toMatchObject({ tools: [], files: [], hiddenTools: 0, report: undefined });
  expect(v.status.label).toBe('Done');
});

test('formatDuration', () => {
  expect(formatDuration(68)).toBe('68 ms');
  expect(formatDuration(1781)).toBe('1.8 s');
  expect(formatDuration(59_999)).toBe('60.0 s');
  expect(formatDuration(60_000)).toBe('1:00');
  expect(formatDuration(3_725_000)).toBe('1:02:05');
});
