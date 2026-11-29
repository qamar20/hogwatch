import { expect, test, vi } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { createStore, setConnected } from '../src/state/store';

const w = (id: string, lastEventAt: number) => ({ id, lastEventAt }) as WireSession;
const ids = (store: ReturnType<typeof createStore>) => store.getState().sessions.map((s) => s.id);

test('a snapshot replaces all sessions, newest first', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [w('s1', 1), w('s2', 5)] });
  expect(ids(store)).toEqual(['s2', 's1']);
  store.apply({ type: 'snapshot', sessions: [w('s3', 2)] });
  expect(ids(store)).toEqual(['s3']);
});

test('a session message updates or adds and re-sorts', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [w('s1', 1), w('s2', 5)] });
  store.apply({ type: 'session', session: w('s1', 9) });
  expect(ids(store)).toEqual(['s1', 's2']);
  store.apply({ type: 'session', session: w('s3', 7) });
  expect(ids(store)).toEqual(['s1', 's3', 's2']);
  expect(store.getState().sessions[0].lastEventAt).toBe(9);
});

test('selection follows the newest session until the user picks one', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [w('s1', 1), w('s2', 5)] });
  expect(store.getState().selectedId).toBe('s2');
  store.apply({ type: 'session', session: w('s1', 9) });
  expect(store.getState().selectedId).toBe('s1');
  store.select('s2');
  store.apply({ type: 'session', session: w('s1', 12) });
  expect(store.getState().selectedId).toBe('s2');
});

test('selection falls back when the picked session disappears', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [w('s1', 1), w('s2', 5)] });
  store.select('s1');
  store.apply({ type: 'snapshot', sessions: [w('s2', 6), w('s3', 8)] });
  expect(store.getState().selectedId).toBe('s3');
  store.apply({ type: 'session', session: w('s2', 20) });
  expect(store.getState().selectedId).toBe('s2');
});

test('subscribers are notified and can unsubscribe', () => {
  const store = createStore();
  const listener = vi.fn();
  const off = store.subscribe(listener);
  store.apply({ type: 'snapshot', sessions: [w('s1', 1)] });
  setConnected(store, true);
  expect(listener).toHaveBeenCalledTimes(2);
  expect(store.getState().connected).toBe(true);
  off();
  store.apply({ type: 'snapshot', sessions: [] });
  expect(listener).toHaveBeenCalledTimes(2);
});

test('an empty snapshot leaves selectedId null', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [] });
  expect(store.getState()).toEqual({ sessions: [], selectedId: null, selectedAgentId: null, inspectorFocus: null, connected: false });
});

const withAgents = (id: string, lastEventAt: number, workers: string[]) =>
  ({ id, lastEventAt, foreman: { id: `main:${id}` }, workers: workers.map((w) => ({ id: w })) }) as unknown as WireSession;

test('selectAgent sets and clears the selected agent', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1'])] });
  store.selectAgent('a1');
  expect(store.getState().selectedAgentId).toBe('a1');
  store.selectAgent('main:s1');
  expect(store.getState().selectedAgentId).toBe('main:s1');
  store.selectAgent(null);
  expect(store.getState().selectedAgentId).toBeNull();
});

test('switching session clears the selected agent', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1']), withAgents('s2', 5, ['b1'])] });
  store.selectAgent('b1');
  store.select('s1');
  expect(store.getState().selectedAgentId).toBeNull();
});

test('the selected agent is cleared when it disappears from the session', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1', 'a2'])] });
  store.selectAgent('a2');
  store.apply({ type: 'session', session: withAgents('s1', 2, ['a1', 'a2']) });
  expect(store.getState().selectedAgentId).toBe('a2');
  store.apply({ type: 'session', session: withAgents('s1', 3, ['a1']) });
  expect(store.getState().selectedAgentId).toBeNull();
});

test('a newer session taking over the selection clears the selected agent', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1'])] });
  store.selectAgent('a1');
  store.apply({ type: 'session', session: withAgents('s2', 9, ['b1']) });
  expect(store.getState().selectedId).toBe('s2');
  expect(store.getState().selectedAgentId).toBeNull();
});

test('selecting with report focus records it; plain selection and clearing reset it', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1', 'a2'])] });
  store.selectAgent('a1', 'report');
  expect(store.getState().inspectorFocus).toBe('report');
  store.selectAgent('a2');
  expect(store.getState().inspectorFocus).toBeNull();
  store.selectAgent('a1', 'report');
  store.selectAgent(null);
  expect(store.getState()).toMatchObject({ selectedAgentId: null, inspectorFocus: null });
});

test('focus clears when the selection is cleared by a session switch', () => {
  const store = createStore();
  store.apply({ type: 'snapshot', sessions: [withAgents('s1', 1, ['a1']), withAgents('s2', 5, ['b1'])] });
  store.selectAgent('b1', 'report');
  store.select('s1');
  expect(store.getState()).toMatchObject({ selectedAgentId: null, inspectorFocus: null });
});
