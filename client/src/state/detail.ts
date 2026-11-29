// Full agent detail (tool history, files, report) from GET /api/agents/:id.
import type { Agent, WireAgent } from '../../../server/src/types';

export type DetailResult = { state: 'ok'; agent: Agent } | { state: 'missing' } | { state: 'error' };

/** Changes when the detail is worth refetching; the clock alone never changes it. */
export function detailKey(agent: WireAgent): string {
  return `${agent.status}|${agent.toolCount}|${agent.filesTouched.length}|${agent.hasReport}`;
}

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';

/** Resolves to a result for every outcome except an abort, which rejects so callers can drop it. */
export async function fetchAgentDetail(
  agentId: string,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<DetailResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(`/api/agents/${encodeURIComponent(agentId)}`, { signal: opts.signal });
    if (res.status === 404) return { state: 'missing' };
    if (!res.ok) return { state: 'error' };
    return { state: 'ok', agent: (await res.json()) as Agent };
  } catch (e) {
    if (isAbort(e)) throw e;
    return { state: 'error' };
  }
}
