import { describe, expect, test } from 'vitest';
import type { ReceivedEvent, Session } from '../src/types';
import { FIXTURE_SESSION, fold, loadFixture } from './helpers';

const events = loadFixture();
const through = (index: number): Session => fold(events.slice(0, index + 1)).sessions[FIXTURE_SESSION];
const worker = (s: Session, id: string) => s.workers.find((w) => w.id === id)!;

const EXPECTED_WORKERS = [
  ['Agent 1', 'aec566b4610f6fcdc', 'Explore', 'Summarize docs directory', undefined],
  ['Agent 2', 'af141e42a8455c540', 'Explore', 'Summarize hook directory', undefined],
  ['Agent 3', 'afa9c6041c2351fc9', 'Explore', 'Summarize probe directory', undefined],
  ['Agent 4', 'a18bb633717b40d13', 'general-purpose', 'Write note and read back', undefined],
  ['Agent 5', 'adf5a4fc007c90b94', 'general-purpose', 'Read note file back', 'a18bb633717b40d13'],
];

describe('the Milestone 0 recording, folded', () => {
  const state = fold(events);
  const s = state.sessions[FIXTURE_SESSION];

  test('has one session with the five real workers, correctly linked', () => {
    expect(Object.keys(state.sessions)).toHaveLength(1);
    expect(s.workers.map((w) => [w.name, w.id, w.type, w.assignment, w.parentId])).toEqual(EXPECTED_WORKERS);
  });

  test('finishes every worker and building', () => {
    expect(s.workers.every((w) => w.status === 'done')).toBe(true);
    expect(s.buildings.map((b) => b.state)).toEqual(Array(5).fill('built'));
    expect(s.workers.map((w) => w.toolHistory.length)).toEqual([1, 2, 2, 2, 1]);
  });

  test('has one joined and one finished line per worker, and four waits', () => {
    expect(s.feed.filter((f) => f.kind === 'joined')).toHaveLength(5);
    expect(s.feed.filter((f) => f.kind === 'finished')).toHaveLength(5);
    expect(s.feed.filter((f) => f.kind === 'waiting')).toHaveLength(4);
  });

  test("records the foreman's own calls, files and end state", () => {
    expect(s.foreman.toolHistory.map((c) => [c.name, c.outcome])).toEqual([
      ['ToolSearch', 'ok'],
      ['Write', 'ok'],
      ['Agent', 'ok'],
      ['Agent', 'ok'],
      ['Agent', 'ok'],
      ['Agent', 'ok'],
      ['Bash', 'failed'],
      ['Read', 'failed'],
    ]);
    expect(s.foreman.filesTouched).toEqual(['~/dev/hogwatch/probe/out/main.txt']);
    expect(s.foreman.status).toBe('idle');
    expect(s.status).toBe('ended');
  });
});

describe('the recording, mid-session', () => {
  test('a worker waits on its permission request, then continues', () => {
    expect(worker(through(21), 'aec566b4610f6fcdc').status).toBe('waiting');
    expect(worker(through(33), 'aec566b4610f6fcdc').status).toBe('thinking');
  });

  test('a worker that waits for its own subagent stops, resumes, and finishes', () => {
    expect(worker(through(48), 'a18bb633717b40d13').status).toBe('done');
    const resumed = through(57);
    expect(worker(resumed, 'a18bb633717b40d13').status).toBe('thinking');
    expect(resumed.buildings.find((b) => b.agentId === 'a18bb633717b40d13')?.state).toBe('scaffold');
  });

  test('a worker gets its assignment when its launch is confirmed', () => {
    expect(worker(through(11), 'aec566b4610f6fcdc').assignment).toBeUndefined();
    expect(worker(through(12), 'aec566b4610f6fcdc').assignment).toBe('Summarize docs directory');
  });
});

test('delivery order does not change the result', () => {
  // Move each agent's first SubagentStart to just after the PostToolUse(Agent) naming it.
  const reordered: ReceivedEvent[] = [];
  const firstStarts = new Map<string, ReceivedEvent>();
  const seen = new Set<string>();
  for (const e of events) {
    const id = e.payload.agent_id as string | undefined;
    if (e.payload.hook_event_name === 'SubagentStart' && id && !seen.has(id)) {
      seen.add(id);
      firstStarts.set(id, e);
      continue;
    }
    reordered.push(e);
  }
  const out: ReceivedEvent[] = [];
  for (const e of reordered) {
    out.push(e);
    const linked = (e.payload.tool_response as { agentId?: string } | undefined)?.agentId;
    if (e.payload.hook_event_name === 'PostToolUse' && linked && firstStarts.has(linked)) {
      out.push(firstStarts.get(linked)!);
      firstStarts.delete(linked);
    }
  }
  expect(out).toHaveLength(events.length);
  const s = fold(out).sessions[FIXTURE_SESSION];
  expect(s.workers.map((w) => [w.name, w.id, w.type, w.assignment, w.parentId])).toEqual(EXPECTED_WORKERS);
  expect(s.workers.every((w) => w.status === 'done')).toBe(true);
});

describe('delivery jitter: swapping two events that arrived within 100 ms', () => {
  const summary = (s: Session) => ({
    workers: [...s.workers].sort((a, b) => a.id.localeCompare(b.id)).map((w) => [w.id, w.assignment, w.parentId, w.status]),
    buildings: s.buildings.map((b) => b.state).sort(),
    feed: ['joined', 'finished', 'waiting', 'failed'].map((k) => s.feed.filter((f) => f.kind === k).length),
    foreman: s.foreman.status,
    reports: s.workers.filter((w) => w.finalReport).length,
  });
  const baseline = summary(fold(events).sessions[FIXTURE_SESSION]);
  const swapped = (i: number) => {
    const copy = [...events];
    [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
    return copy;
  };
  const close = events.flatMap((e, i) => (i + 1 < events.length && events[i + 1].receivedAt - e.receivedAt < 100 ? [i] : []));

  test('there are such pairs to test', () => {
    expect(close.length).toBeGreaterThan(10);
  });

  test.each(close)('swapping %i and the next event keeps the outcome', (i) => {
    expect(summary(fold(swapped(i)).sessions[FIXTURE_SESSION])).toEqual(baseline);
  });

  test('waiting survives the permission request arriving before its tool call', () => {
    expect(fold(swapped(4).slice(0, 6)).sessions[FIXTURE_SESSION].foreman.status).toBe('waiting');
    const s = fold(swapped(36).slice(0, 38)).sessions[FIXTURE_SESSION];
    expect(s.workers.find((w) => w.id === 'af141e42a8455c540')?.status).toBe('waiting');
  });

  test('a late Stop does not idle the foreman during the next turn', () => {
    expect(fold(swapped(42).slice(0, 44)).sessions[FIXTURE_SESSION].foreman.status).toBe('thinking');
  });
});
