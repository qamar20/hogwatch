// What the status pill shows for a session.
import type { AgentStatus, WireSession } from '../../../server/src/types';

const ENDED: AgentStatus[] = ['idle', 'done', 'failed'];

export function sessionProgress(session: WireSession): { working: boolean; built: number; total: number } {
  const working =
    !ENDED.includes(session.foreman.status) || session.workers.some((w) => w.status !== 'done' && w.status !== 'failed');
  return {
    working,
    built: session.buildings.filter((b) => b.state === 'built').length,
    total: session.buildings.length,
  };
}
