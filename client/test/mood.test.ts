import { expect, test } from 'vitest';
import { loadMoodSetting, moodFor, MOOD_KEY, saveMoodSetting } from '../src/state/mood';

const at = (h: number, m: number) => new Date(2026, 10, 29, h, m);

test('auto is day from 07:00 to 18:59 local time', () => {
  expect(moodFor('auto', at(6, 59))).toBe('night');
  expect(moodFor('auto', at(7, 0))).toBe('day');
  expect(moodFor('auto', at(18, 59))).toBe('day');
  expect(moodFor('auto', at(19, 0))).toBe('night');
  expect(moodFor('day', at(23, 0))).toBe('day');
  expect(moodFor('night', at(12, 0))).toBe('night');
});

test('loading falls back to auto on junk or a throwing storage', () => {
  const store = (v: string | null) => ({ getItem: (k: string) => (k === MOOD_KEY ? v : null) });
  expect(loadMoodSetting(store('dusk'))).toBe('auto');
  expect(loadMoodSetting(store(null))).toBe('auto');
  expect(loadMoodSetting({ getItem: () => { throw new Error('denied'); } })).toBe('auto');
  expect(loadMoodSetting(store('night'))).toBe('night');
});

test('saving swallows storage errors', () => {
  const saved: string[] = [];
  saveMoodSetting('day', { setItem: (k, v) => saved.push(`${k}=${v}`) });
  expect(saved).toEqual([`${MOOD_KEY}=day`]);
  expect(() => saveMoodSetting('night', { setItem: () => { throw new Error('quota'); } })).not.toThrow();
});
