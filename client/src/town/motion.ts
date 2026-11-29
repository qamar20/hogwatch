// Where a worker is at a given moment: a pure function of its start/end times. No stored
// state, so a page opened late, a replay and a live session all agree.

export const WALK_SPEED = 4; // world units per second
export const LINGER_MS = 2000; // a finished worker stays this long before walking home
export const HUT_DOOR = { x: 1.6, z: 1.6 };

export type Phase = 'walking-in' | 'working' | 'lingering' | 'walking-out' | 'gone';
export interface Pose {
  x: number;
  z: number;
  phase: Phase;
  visible: boolean;
  heading: number;
}

/** Where a worker stands while working: the front corner of its lot. */
export function standPoint(lot: { x: number; z: number }): { x: number; z: number } {
  return { x: lot.x + 1.4, z: lot.z + 1.4 };
}

const between = (a: { x: number; z: number }, b: { x: number; z: number }, f: number) => ({
  x: a.x + (b.x - a.x) * f,
  z: a.z + (b.z - a.z) * f,
});
const headingOf = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  Math.atan2(to.x - from.x, to.z - from.z);

export function workerPose(
  w: { startedAt: number; endedAt?: number },
  lot: { x: number; z: number },
  now: number,
  reducedMotion = false,
): Pose {
  const start = w.startedAt;
  const end = w.endedAt === undefined ? undefined : Math.max(w.endedAt, start);
  const t = Math.max(now, start);
  const stand = standPoint(lot);
  const walkMs = reducedMotion ? 0 : (Math.hypot(stand.x - HUT_DOOR.x, stand.z - HUT_DOOR.z) / WALK_SPEED) * 1000;
  const arrival = start + walkMs;

  if (t < arrival) {
    const p = between(HUT_DOOR, stand, (t - start) / walkMs);
    return { ...p, phase: 'walking-in', visible: true, heading: headingOf(HUT_DOOR, stand) };
  }
  if (end === undefined || t < end) {
    return { ...stand, phase: 'working', visible: true, heading: 0 };
  }
  const leaveAt = Math.max(end, arrival) + LINGER_MS;
  if (t < leaveAt) {
    return { ...stand, phase: 'lingering', visible: true, heading: 0 };
  }
  if (t < leaveAt + walkMs) {
    const p = between(stand, HUT_DOOR, (t - leaveAt) / walkMs);
    return { ...p, phase: 'walking-out', visible: true, heading: headingOf(stand, HUT_DOOR) };
  }
  return { ...HUT_DOOR, phase: 'gone', visible: false, heading: 0 };
}
