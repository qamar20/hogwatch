// What the inspector panel shows for one agent: live status from the store, history and
// report from the agent-detail endpoint (null until it has loaded).
import type { Agent, WireAgent, WireSession } from '../../../server/src/types';
import { formatElapsed, tagContent, type Tone } from '../town/tags';

export const TOOL_LIMIT = 200;

export interface ToolRow {
  key: string;
  name: string;
  summary: string;
  outcome: 'ok' | 'failed' | 'denied' | 'running';
  duration?: string;
}

export interface InspectorView {
  title: string;
  subtitle: string;
  launchedBy?: { id: string; name: string };
  assignment?: string;
  status: { label: string; tone: Tone; elapsed: string };
  tools: ToolRow[];
  hiddenTools: number;
  files: string[];
  report?: { heading: 'Final report' | 'Latest reply'; text: string };
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return formatElapsed(ms);
}

export function inspectorView(live: WireAgent, session: WireSession, detail: Agent | null, now: number): InspectorView {
  const foreman = live.kind === 'foreman';
  const running = session.workers.filter((w) => w.status !== 'done' && w.status !== 'failed').length;
  const tag = tagContent(live, now, running);

  let launchedBy: InspectorView['launchedBy'];
  if (!foreman) {
    const parent = live.parentId ? session.workers.find((w) => w.id === live.parentId) : undefined;
    launchedBy = parent ? { id: parent.id, name: parent.name } : { id: session.foreman.id, name: 'Foreman' };
  }

  const history = detail?.toolHistory ?? [];
  const hiddenTools = Math.max(0, history.length - TOOL_LIMIT);
  const tools: ToolRow[] = history.slice(hiddenTools).map((call, i) => ({
    key: `${call.toolUseId}:${hiddenTools + i}`,
    name: call.name,
    summary: call.inputSummary,
    outcome: call.outcome ?? 'running',
    duration: call.durationMs === undefined ? undefined : formatDuration(call.durationMs),
  }));

  return {
    title: foreman ? 'Foreman' : live.name,
    subtitle: foreman ? 'Main agent' : live.type,
    launchedBy,
    assignment: live.assignment,
    status: {
      label: tag.activity,
      tone: tag.tone,
      elapsed: formatElapsed(Math.max(0, (live.endedAt ?? now) - live.startedAt)),
    },
    tools,
    hiddenTools,
    files: detail?.filesTouched ?? [],
    report: detail?.finalReport
      ? { heading: foreman ? 'Latest reply' : 'Final report', text: detail.finalReport }
      : undefined,
  };
}
