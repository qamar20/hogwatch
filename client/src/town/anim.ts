// Small animation curves. Pure functions of time, so a frame can be computed for any moment.

export const RISE_MS = 700;
const RISE_FROM = 0.05;

/** Ease out with a slight overshoot: f(0) = 0, f(1) = 1, above 1 shortly before the end. */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/** Vertical scale of a building that finished at `startedAt`. */
export function riseScale(startedAt: number, now: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  const p = (now - startedAt) / RISE_MS;
  if (p <= 0) return RISE_FROM;
  if (p >= 1) return 1;
  return RISE_FROM + (1 - RISE_FROM) * easeOutBack(p);
}
