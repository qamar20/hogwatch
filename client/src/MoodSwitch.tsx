import { Icon } from './Icon';
import type { Mood, MoodSetting } from './state/mood';

const OPTIONS: { value: MoodSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
];

/** Auto · Day · Night. While on Auto, a sun or moon shows which mood is in use. */
export function MoodSwitch({ setting, mood, onChange }: { setting: MoodSetting; mood: Mood; onChange(s: MoodSetting): void }) {
  return (
    <div className="pill mood" role="radiogroup" aria-label="Look">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={setting === o.value}
          className={setting === o.value ? 'on' : undefined}
          onClick={() => onChange(o.value)}
          title={o.value === 'auto' ? 'Day from 07:00 to 19:00, night otherwise' : undefined}
        >
          {o.value === 'auto' && <Icon glyph={mood === 'day' ? 'sun' : 'moon'} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
