import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connect } from '../src/state/connection';
import { createStore } from '../src/state/store';

class FakeSocket {
  static instances: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  open() {
    this.onopen?.();
  }
  message(data: unknown) {
    this.onmessage?.({ data });
  }
  drop() {
    this.onclose?.();
  }
  close() {
    this.closed = true;
    this.onclose?.();
  }
}

const Impl = FakeSocket as unknown as typeof WebSocket;

beforeEach(() => {
  FakeSocket.instances = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

test('marks connected on open and applies messages', () => {
  const store = createStore();
  connect(store, { url: 'ws://h/ws', WebSocketImpl: Impl });
  const ws = FakeSocket.instances[0];
  expect(ws.url).toBe('ws://h/ws');
  ws.open();
  expect(store.getState().connected).toBe(true);
  ws.message(JSON.stringify({ type: 'snapshot', sessions: [{ id: 's1', lastEventAt: 1 }] }));
  expect(store.getState().selectedId).toBe('s1');
});

test('ignores messages that are not JSON', () => {
  const store = createStore();
  connect(store, { url: 'ws://h/ws', WebSocketImpl: Impl });
  const ws = FakeSocket.instances[0];
  ws.open();
  expect(() => ws.message('{nope')).not.toThrow();
  expect(store.getState().sessions).toEqual([]);
});

test('reconnects after close with backoff, resetting on open', () => {
  const store = createStore();
  connect(store, { url: 'ws://h/ws', WebSocketImpl: Impl });
  const waits = [1000, 2000, 4000, 5000];
  for (const [i, wait] of waits.entries()) {
    FakeSocket.instances[i].drop();
    expect(store.getState().connected).toBe(false);
    vi.advanceTimersByTime(wait - 1);
    expect(FakeSocket.instances).toHaveLength(i + 1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(i + 2);
  }
  FakeSocket.instances[4].open();
  FakeSocket.instances[4].drop();
  vi.advanceTimersByTime(1000);
  expect(FakeSocket.instances).toHaveLength(6);
});

test('close() stops reconnecting', () => {
  const store = createStore();
  const conn = connect(store, { url: 'ws://h/ws', WebSocketImpl: Impl });
  conn.close();
  expect(FakeSocket.instances[0].closed).toBe(true);
  vi.advanceTimersByTime(60_000);
  expect(FakeSocket.instances).toHaveLength(1);
});
