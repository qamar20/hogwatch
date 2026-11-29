// The blueprint panel: the session's task list, or null when it has none.
import type { WireSession } from '../../../server/src/types';

export interface BlueprintView {
  items: { id: string; subject: string; done: boolean }[];
  done: number;
  total: number;
}

export function blueprintView(session: WireSession): BlueprintView | null {
  if (!session.tasks.length) return null;
  const items = session.tasks.map((t) => ({ id: t.id, subject: t.subject || `Task ${t.id}`, done: t.status === 'completed' }));
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}
