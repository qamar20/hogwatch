import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { WireSession } from '../../server/src/types';
import { Feed } from './Feed';
import { MoodSwitch } from './MoodSwitch';
import { Roster } from './Roster';
import { connect } from './state/connection';
import { groupSessions } from './state/feed';
import { loadMoodSetting, type MoodSetting, moodFor, saveMoodSetting } from './state/mood';
import { NARROW_QUERY, feedShown, rosterShown } from './state/panels';
import { sessionProgress } from './state/progress';
import { createStore } from './state/store';
import { TownView } from './town/TownView';

const startedAt = (s: WireSession) =>
  new Date(s.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export function App() {
  const store = useMemo(createStore, []);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => {
    const connection = connect(store);
    return () => connection.close();
  }, [store]);

  // Mood: Auto follows the local clock (re-checked every minute) unless pinned.
  const [moodSetting, setMoodSetting] = useState<MoodSetting>(() => loadMoodSetting());
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const mood = moodFor(moodSetting, clock);
  const changeMood = (s: MoodSetting) => {
    setMoodSetting(s);
    saveMoodSetting(s);
  };

  const [feedOpen, setFeedOpen] = useState(true);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const onChange = () => {
      setNarrow(query.matches);
      // Entering a narrow window starts with the roster, not the feed.
      if (query.matches) setFeedOpen(false);
    };
    query.addEventListener('change', onChange);
    if (query.matches) setFeedOpen(false);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Escape clears the selection (its card returns to its default view).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest('select, input, textarea')) return;
      store.selectAgent(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const session = state.sessions.find((s) => s.id === state.selectedId);
  const p = session ? sessionProgress(session) : undefined;
  const showFeed = Boolean(session) && feedShown({ narrow, feedOpen });
  const showRoster = Boolean(session) && rosterShown({ narrow, feedOpen });
  const select = (id: string | null, focus?: 'report') => {
    store.selectAgent(id, focus);
    if (id && narrow) setFeedOpen(false); // selecting brings the roster back
  };

  return (
    <div className="app" data-mood={mood}>
      {session ? (
        <div className={`stage${showFeed ? ' with-feed' : ''}${showRoster ? ' with-side' : ''}`}>
          <TownView key={mood} mood={mood} session={session} selectedAgentId={state.selectedAgentId} onSelectAgent={select} />
        </div>
      ) : (
        <p className="empty">{state.connected ? 'Waiting for a Claude Code session to report in.' : 'Connecting to HogWatch…'}</p>
      )}

      <header className="bar">
        <div className="pill">
          <span className={`dot ${state.connected ? 'on' : 'off'}`} title={state.connected ? 'Connected' : 'Not connected, retrying'} />
          {state.sessions.length >= 2 ? (
            <select aria-label="Session" value={state.selectedId ?? ''} onChange={(e) => store.select(e.target.value)}>
              {groupSessions(state.sessions).map((g) => (
                <optgroup key={g.project} label={g.project}>
                  {g.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {g.project}, started {startedAt(s)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : (
            <span className="project">{session?.projectName || 'HogWatch'}</span>
          )}
        </div>
        {p && (
          <div className="pill status" aria-live="polite">
            <b className={p.working ? 'working' : 'idle'}>{p.working ? 'Working' : 'Idle'}</b>
            <span className="track" aria-hidden="true">
              <span style={{ width: p.total ? `${(100 * p.built) / p.total}%` : '0%' }} />
            </span>
            <span className="count">
              {p.built} of {p.total} built
            </span>
          </div>
        )}
        {session && !showFeed && (
          <button type="button" className="pill show-feed" onClick={() => setFeedOpen(true)}>
            Show feed
          </button>
        )}
        {session && !showRoster && (
          <button type="button" className="pill show-feed" onClick={() => setFeedOpen(false)}>
            Show agents
          </button>
        )}
        <MoodSwitch setting={moodSetting} mood={mood} onChange={changeMood} />
      </header>

      {session && showFeed && (
        <Feed session={session} selectedAgentId={state.selectedAgentId} onSelectAgent={select} onHide={() => setFeedOpen(false)} />
      )}
      {session && showRoster && <Roster session={session} selectedId={state.selectedAgentId} focus={state.inspectorFocus} onSelect={select} />}
    </div>
  );
}
