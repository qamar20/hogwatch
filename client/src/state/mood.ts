// Which look the town uses: Morning shift by day, Night shift otherwise, or pinned by the user.

export type Mood = 'day' | 'night';
export type MoodSetting = 'auto' | 'day' | 'night';
export const MOOD_KEY = 'hogwatch.mood';

const DAY_FROM_HOUR = 7;
const NIGHT_FROM_HOUR = 19;

export function moodFor(setting: MoodSetting, now: Date): Mood {
  if (setting !== 'auto') return setting;
  const h = now.getHours();
  return h >= DAY_FROM_HOUR && h < NIGHT_FROM_HOUR ? 'day' : 'night';
}

const SETTINGS: readonly MoodSetting[] = ['auto', 'day', 'night'];

const browserStorage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** The saved setting, or 'auto' when nothing usable is stored or storage is unavailable. */
export function loadMoodSetting(storage: Pick<Storage, 'getItem'> | undefined = browserStorage()): MoodSetting {
  try {
    const value = storage?.getItem(MOOD_KEY);
    return SETTINGS.includes(value as MoodSetting) ? (value as MoodSetting) : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveMoodSetting(setting: MoodSetting, storage: Pick<Storage, 'setItem'> | undefined = browserStorage()): void {
  try {
    storage?.setItem(MOOD_KEY, setting);
  } catch {
    // Private mode or a full quota: the setting just won't survive a reload.
  }
}
