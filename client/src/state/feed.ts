// What the feed panel and session picker show, derived from wire sessions.
import type { FeedItem, WireSession } from '../../../server/src/types';

export interface FeedLine {
  key: string;
  at: number;
  agentId: string;
  name: string;
  kind: FeedItem['kind'];
  text: string;
  hasReport: boolean;
  /** How many back-to-back identical permission requests this line stands for. */
  count: number;
}

const READ_THE_REPORT = / Read the report$/;

export function feedLines(session: WireSession): FeedLine[] {
  const workers = new Map(session.workers.map((w) => [w.id, w]));
  const seen = new Map<string, number>();
  const lines: FeedLine[] = [];
  for (const item of session.feed) {
    // An agent asking again for the same tool, with nothing in between, extends the line above.
    const last = lines.at(-1);
    if ((item.kind === 'waiting' || item.kind === 'checking') && last?.kind === item.kind && last.agentId === item.agentId && last.text === item.text) {
      last.count += 1;
      last.at = item.at;
      continue;
    }
    const worker = workers.get(item.agentId);
    const name =
      worker?.name ?? (item.agentId === session.foreman.id ? 'Foreman' : item.agentId.slice(0, 7) || 'agent');
    const hasReport = item.kind === 'finished' && Boolean(worker?.hasReport);
    // The panel shows "Read the report" as a link only when there is one.
    const text = item.kind === 'finished' ? item.text.replace(READ_THE_REPORT, '') : item.text;
    // Keys count earlier identical lines, not absolute positions, so they survive the cap dropping old lines.
    const prefix = `${item.at}:${item.agentId}:${item.kind}`;
    const n = seen.get(prefix) ?? 0;
    seen.set(prefix, n + 1);
    lines.push({ key: `${prefix}:${n}`, at: item.at, agentId: item.agentId, name, kind: item.kind, text, hasReport, count: 1 });
  }
  return lines;
}

export function groupSessions(sessions: WireSession[]): { project: string; sessions: WireSession[] }[] {
  const groups = new Map<string, WireSession[]>();
  for (const s of [...sessions].sort((a, b) => b.lastEventAt - a.lastEventAt)) {
    const project = s.projectName || 'session';
    groups.set(project, [...(groups.get(project) ?? []), s]);
  }
  return [...groups].map(([project, list]) => ({ project, sessions: list }));
}

/** Picker label: project, start date and time ("buddy-3d, Sat 5 Dec, 14:51"); the year only when it isn't this year's. */
export function sessionLabel(session: WireSession, now: number = Date.now(), locale?: string): string {
  const start = new Date(session.startedAt);
  const date = start.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(start.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}),
  });
  const time = start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${session.projectName}, ${date}, ${time}`;
}
