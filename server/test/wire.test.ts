import { expect, test } from 'vitest';
import { toWireSession } from '../src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from './helpers';

const session = fold(loadFixture()).sessions[FIXTURE_SESSION];

test('drops dispatches, tool history, prompts and reports', () => {
  const w = toWireSession(session);
  expect('dispatches' in w).toBe(false);
  for (const a of [w.foreman, ...w.workers]) {
    expect('toolHistory' in a).toBe(false);
    expect('finalReport' in a).toBe(false);
    expect('prompt' in a).toBe(false);
  }
});

test('adds tool counts and report flags', () => {
  const w = toWireSession(session);
  expect(w.workers.map((a) => a.toolCount)).toEqual([1, 2, 2, 2, 1]);
  expect(w.workers.every((a) => a.hasReport)).toBe(true);
  expect(w.foreman.toolCount).toBe(8);
});

test('keeps what the town needs and is smaller than the full session', () => {
  const w = toWireSession(session);
  expect(w.workers.map((a) => [a.name, a.assignment, a.status, a.parentId])).toEqual(
    session.workers.map((a) => [a.name, a.assignment, a.status, a.parentId]),
  );
  expect(w.buildings).toEqual(session.buildings);
  expect(w.feed).toEqual(session.feed);
  expect(JSON.stringify(w).length).toBeLessThan(JSON.stringify(session).length);
});

test('does not mutate the session', () => {
  const before = JSON.stringify(session);
  toWireSession(session);
  expect(JSON.stringify(session)).toBe(before);
});

test('recentCalls holds the last 3 tool calls, oldest first, without input', () => {
  const w = toWireSession(session);
  const full = session.foreman.toolHistory;
  expect(full.length).toBeGreaterThan(3);
  expect(w.foreman.recentCalls).toEqual(
    full.slice(-3).map((c) => ({ name: c.name, inputSummary: c.inputSummary, outcome: c.outcome, durationMs: c.durationMs })),
  );
  for (const call of w.foreman.recentCalls) expect('input' in call).toBe(false);
});

test('an agent with no calls has recentCalls []', () => {
  const w = toWireSession({ ...session, foreman: { ...session.foreman, toolHistory: [] } });
  expect(w.foreman.recentCalls).toEqual([]);
});
