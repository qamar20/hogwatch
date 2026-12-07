// The right-hand roster (design §5.5): the foreman first, then agents waiting for permission
// (oldest wait first), then working agents (most recently started first), then a Done group.
// Subagents get their own card in their status group and are also listed under their parent.
import type { WireAgent, WireSession } from '../../../server/src/types';

export type CardLevel = 'collapsed' | 'default' | 'full';
export interface RosterCard {
  id: string;
  level: CardLevel;
  /** The launching agent's name, for subagents. */
  parentName?: string;
  /** Ids of the agents this one launched. */
  subagents: string[];
}
export interface RosterView {
  foreman: RosterCard;
  waiting: RosterCard[];
  working: RosterCard[];
  done: RosterCard[];
  /** Agents (the foreman included) waiting for permission. */
  needYou: number;
  /** Number of workers. */
  total: number;
}

const byId = (a: WireAgent, b: WireAgent) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function rosterView(
  session: WireSession,
  opts: { selectedId: string | null; expanded: ReadonlySet<string>; collapsed: ReadonlySet<string> },
): RosterView {
  const names = new Map(session.workers.map((w) => [w.id, w.name]));
  const children = new Map<string, string[]>();
  for (const w of [...session.workers].sort(byId)) {
    if (w.parentId) children.set(w.parentId, [...(children.get(w.parentId) ?? []), w.id]);
  }
  const level = (id: string, fallback: CardLevel): CardLevel => {
    if (id === opts.selectedId || opts.expanded.has(id)) return 'full';
    if (opts.collapsed.has(id)) return 'collapsed';
    return fallback;
  };
  const card = (a: WireAgent, fallback: CardLevel): RosterCard => {
    const c: RosterCard = { id: a.id, level: level(a.id, fallback), subagents: children.get(a.id) ?? [] };
    if (a.parentId && names.has(a.parentId)) c.parentName = names.get(a.parentId);
    return c;
  };

  const needsYou = (a: WireAgent) => a.status === 'waiting' && !a.permissionCheck;
  const waiting = session.workers.filter(needsYou);
  const done = session.workers.filter((w) => w.status === 'done' || w.status === 'failed');
  const working = session.workers.filter((w) => !waiting.includes(w) && !done.includes(w));
  waiting.sort((a, b) => a.statusSince - b.statusSince || byId(a, b));
  working.sort((a, b) => b.startedAt - a.startedAt || byId(a, b));
  done.sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0) || byId(a, b));

  return {
    foreman: card(session.foreman, 'default'),
    waiting: waiting.map((w) => card(w, 'default')),
    working: working.map((w) => card(w, 'default')),
    done: done.map((w) => card(w, 'collapsed')),
    needYou: waiting.length + (needsYou(session.foreman) ? 1 : 0),
    total: session.workers.length,
  };
}
