import { describe, expect, test } from 'vitest';
import { HUT_DOOR, LINGER_MS, standPoint, WALK_SPEED, workerPose } from '../src/town/motion';

const lot = { x: 10, z: 0 };
const sp = standPoint(lot);
const walkMs = (Math.hypot(sp.x - HUT_DOOR.x, sp.z - HUT_DOOR.z) / WALK_SPEED) * 1000;
const T0 = 1_000_000;

describe('constants', () => {
  test('pinned values', () => {
    expect(WALK_SPEED).toBe(4);
    expect(LINGER_MS).toBe(2000);
    expect(HUT_DOOR).toEqual({ x: 1.6, z: 1.6 });
    expect(sp).toEqual({ x: 11.4, z: 1.4 });
  });
});

test('walks from the hut door to the lot at 4 units/s', () => {
  const start = workerPose({ startedAt: T0 }, lot, T0);
  expect(start).toMatchObject({ x: HUT_DOOR.x, z: HUT_DOOR.z, phase: 'walking-in', visible: true });
  const mid = workerPose({ startedAt: T0 }, lot, T0 + walkMs / 2);
  expect(mid.phase).toBe('walking-in');
  expect(mid.x).toBeCloseTo((HUT_DOOR.x + sp.x) / 2, 6);
  expect(mid.z).toBeCloseTo((HUT_DOOR.z + sp.z) / 2, 6);
  expect(mid.heading).toBeCloseTo(Math.atan2(sp.x - HUT_DOOR.x, sp.z - HUT_DOOR.z), 6);
});

test('works at the stand point until it ends', () => {
  const p = workerPose({ startedAt: T0 }, lot, T0 + walkMs + 10);
  expect(p).toEqual({ x: sp.x, z: sp.z, phase: 'working', visible: true, heading: 0 });
});

test('lingers, walks home, then is gone', () => {
  const w = { startedAt: T0, endedAt: T0 + walkMs + 5000 };
  expect(workerPose(w, lot, w.endedAt + 1000)).toMatchObject({ phase: 'lingering', x: sp.x, z: sp.z, visible: true });
  const out = workerPose(w, lot, w.endedAt + LINGER_MS + walkMs / 2);
  expect(out.phase).toBe('walking-out');
  expect(out.x).toBeCloseTo((HUT_DOOR.x + sp.x) / 2, 6);
  expect(out.heading).toBeCloseTo(Math.atan2(HUT_DOOR.x - sp.x, HUT_DOOR.z - sp.z), 6);
  expect(workerPose(w, lot, w.endedAt + LINGER_MS + walkMs + 1)).toMatchObject({ phase: 'gone', visible: false });
});

test('a worker that ends before arriving lingers at its lot, then walks home', () => {
  const w = { startedAt: T0, endedAt: T0 + 100 };
  expect(workerPose(w, lot, T0 + walkMs / 2).phase).toBe('walking-in');
  expect(workerPose(w, lot, T0 + walkMs + 10).phase).toBe('lingering');
  expect(workerPose(w, lot, T0 + walkMs + LINGER_MS + walkMs + 1).phase).toBe('gone');
});

test('a page opened long after shows ended workers gone and active ones at their lots', () => {
  const hourLater = T0 + 3_600_000;
  expect(workerPose({ startedAt: T0, endedAt: T0 + 60_000 }, lot, hourLater)).toMatchObject({ phase: 'gone', visible: false });
  expect(workerPose({ startedAt: T0 }, lot, hourLater)).toMatchObject({ phase: 'working', x: sp.x, z: sp.z });
});

test('never NaN for odd times', () => {
  const cases = [
    workerPose({ startedAt: T0 }, lot, T0 - 5000),
    workerPose({ startedAt: T0, endedAt: T0 - 5000 }, lot, T0 + 10),
    workerPose({ startedAt: T0, endedAt: undefined }, lot, T0 + 10),
    workerPose({ startedAt: T0 }, { x: HUT_DOOR.x - 1.4, z: HUT_DOOR.z - 1.4 }, T0 + 10),
    workerPose({ startedAt: T0, endedAt: T0 }, { x: HUT_DOOR.x - 1.4, z: HUT_DOOR.z - 1.4 }, T0 + 10_000),
  ];
  for (const p of cases) {
    expect(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.heading)).toBe(true);
  }
  expect(cases[0]).toMatchObject({ x: HUT_DOOR.x, z: HUT_DOOR.z, phase: 'walking-in' });
  expect(cases[3]).toMatchObject({ phase: 'working' });
  expect(cases[4]).toMatchObject({ phase: 'gone' });
});

test('a resumed worker (no endedAt) is at its lot', () => {
  expect(workerPose({ startedAt: T0 }, lot, T0 + 600_000)).toMatchObject({ phase: 'working', visible: true });
});

test('reduced motion: no walking', () => {
  const w = { startedAt: T0, endedAt: T0 + 10_000 };
  expect(workerPose(w, lot, T0 + 1, true)).toEqual({ x: sp.x, z: sp.z, phase: 'working', visible: true, heading: 0 });
  expect(workerPose(w, lot, w.endedAt + LINGER_MS + 1, true)).toMatchObject({ phase: 'gone', visible: false });
});
