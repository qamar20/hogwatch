import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { sessionProgress } from '../src/state/progress';

const session = (foreman: string, workers: string[], states: string[] = []) =>
  ({
    foreman: { status: foreman },
    workers: workers.map((status) => ({ status })),
    buildings: states.map((state) => ({ state })),
  }) as unknown as WireSession;

test('working while the foreman is busy, even with no workers', () => {
  expect(sessionProgress(session('tool', [])).working).toBe(true);
  expect(sessionProgress(session('thinking', [])).working).toBe(true);
  expect(sessionProgress(session('waiting', [])).working).toBe(true);
});

test('working while any worker is still going', () => {
  expect(sessionProgress(session('idle', ['done', 'thinking'])).working).toBe(true);
});

test('idle when the foreman is idle and every worker has ended', () => {
  expect(sessionProgress(session('idle', ['done', 'failed'])).working).toBe(false);
  expect(sessionProgress(session('failed', [])).working).toBe(false);
});

test('counts built buildings over all buildings', () => {
  expect(sessionProgress(session('idle', [], ['built', 'scaffold', 'built', 'failed']))).toMatchObject({ built: 2, total: 4 });
});
