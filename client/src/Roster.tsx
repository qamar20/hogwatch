// The right-hand column: every agent at once, as cards (design §5.5).
import { useEffect, useRef, useState } from 'react';
import type { WireSession } from '../../server/src/types';
import { AgentCard } from './AgentCard';
import { Blueprint } from './Blueprint';
import { Icon } from './Icon';
import { type RosterCard, rosterView } from './state/roster';

interface Props {
  session: WireSession;
  selectedId: string | null;
  focus: 'report' | null;
  onSelect(agentId: string | null, focus?: 'report'): void;
}

const active = (s: WireSession) =>
  [s.foreman, ...s.workers].some((a) => a.status === 'tool' || a.status === 'thinking' || a.status === 'waiting');

export function Roster({ session, selectedId, focus, onSelect }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [doneOpen, setDoneOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const cards = useRef(new Map<string, HTMLElement>());

  // Card state belongs to one session.
  useEffect(() => {
    setExpanded(new Set());
    setCollapsed(new Set());
    setDoneOpen(false);
  }, [session.id]);

  // Timers tick while anyone works or waits.
  const busy = active(session);
  useEffect(() => {
    setNow(Date.now());
    if (!busy) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [busy, session]);

  const v = rosterView(session, { selectedId, expanded, collapsed });
  const running = session.workers.filter((w) => w.status !== 'done' && w.status !== 'failed').length;

  // Selecting an agent scrolls its card into view (opening the Done group if needed).
  useEffect(() => {
    if (!selectedId) return;
    if (v.done.some((c) => c.id === selectedId)) setDoneOpen(true);
    requestAnimationFrame(() => cards.current.get(selectedId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const toggle = (id: string, level: RosterCard['level']) => {
    if (level === 'collapsed') {
      setCollapsed((s) => new Set([...s].filter((x) => x !== id)));
      if (v.done.some((c) => c.id === id)) setExpanded((s) => new Set(s).add(id));
    } else {
      setExpanded((s) => new Set([...s].filter((x) => x !== id)));
      setCollapsed((s) => new Set(s).add(id));
      if (id === selectedId) onSelect(null);
    }
  };
  const showAll = (id: string) => setExpanded((s) => new Set(s).add(id));

  const render = (card: RosterCard) => (
    <AgentCard
      key={card.id}
      ref={(el) => {
        if (el) cards.current.set(card.id, el);
        else cards.current.delete(card.id);
      }}
      session={session}
      card={card}
      now={now}
      running={running}
      selected={card.id === selectedId}
      focus={card.id === selectedId ? focus : null}
      onSelect={onSelect}
      onToggle={(id) => toggle(id, card.level)}
      onShowAll={showAll}
    />
  );

  const doneNames = v.done
    .map((c) => session.workers.find((w) => w.id === c.id)?.name)
    .filter(Boolean)
    .join(' · ');

  return (
    <aside className="roster" aria-label="Agents">
      <div className="rtitle">
        <span>Agents</span>
        <small>
          {v.total} {v.needYou > 0 && <>· <b className="need">{v.needYou} need you</b></>}
        </small>
      </div>
      <div className="rscroll">
        <Blueprint session={session} />
        {render(v.foreman)}
        {v.waiting.map(render)}
        {v.working.map(render)}
        {v.done.length > 0 && (
          <section className={`acard donegrp${doneOpen ? ' open' : ''}`}>
            <button type="button" className="ah" aria-expanded={doneOpen} onClick={() => setDoneOpen((o) => !o)}>
              <span className="who">
                <b>Done</b>
                <small>{doneNames}</small>
              </span>
              <span className="n">{v.done.length}</span>
              <Icon glyph="chevron" className={`tog${doneOpen ? ' up' : ''}`} />
            </button>
          </section>
        )}
        {doneOpen && v.done.map(render)}
      </div>
    </aside>
  );
}
