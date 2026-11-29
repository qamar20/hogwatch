import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState, reduce } from '../src/reducer';
import type { EngineState, HookPayload, ReceivedEvent } from '../src/types';

let seq = 0;

/** A received event with session_id 's1' by default and increasing seq / receivedAt. */
export function ev(
  payload: Partial<HookPayload> & { hook_event_name: string },
  at?: number,
): ReceivedEvent {
  seq += 1;
  return { seq, receivedAt: at ?? 1_000 + seq, payload: { session_id: 's1', ...payload } as HookPayload };
}

export function fold(events: ReceivedEvent[], state: EngineState = createState()): EngineState {
  return events.reduce(reduce, state);
}

export const FIXTURE_SESSION = '08d7cb1c-66e8-4a9a-95b2-5dbdcb8aa529';

/** The Milestone 0 recording; seq is the 0-based line index. */
export function loadFixture(): ReceivedEvent[] {
  // Built with node:path, not new URL(): under jsdom the global URL resolves relative to http://localhost.
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../fixtures/probe-session.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line, i) => {
      const r = JSON.parse(line);
      return { seq: i, receivedAt: r.receivedAt, payload: r.payload };
    });
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
