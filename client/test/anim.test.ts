import { expect, test } from 'vitest';
import { easeOutBack, RISE_MS, riseScale } from '../src/town/anim';

test('easeOutBack starts at 0, ends at 1 and overshoots in between', () => {
  expect(easeOutBack(0)).toBeCloseTo(0, 10);
  expect(easeOutBack(1)).toBeCloseTo(1, 10);
  const peak = Math.max(...Array.from({ length: 99 }, (_, i) => easeOutBack((i + 1) / 100)));
  expect(peak).toBeGreaterThan(1);
});

test('riseScale goes from 0.05 to 1 over 700 ms, and is 1 with reduced motion', () => {
  expect(RISE_MS).toBe(700);
  expect(riseScale(1000, 1000, false)).toBeCloseTo(0.05, 10);
  expect(riseScale(1000, 1350, false)).toBeGreaterThan(0.05);
  expect(riseScale(1000, 1700, false)).toBe(1);
  expect(riseScale(1000, 9000, false)).toBe(1);
  expect(riseScale(1000, 500, false)).toBeCloseTo(0.05, 10);
  expect(riseScale(1000, 1000, true)).toBe(1);
});
