// The browser's view of a session: everything the town needs, without tool history,
// prompts or reports (the inspector fetches those per agent).
import type { Agent, Session, WireAgent, WireSession } from './types';

function toWireAgent(agent: Agent): WireAgent {
  const { toolHistory, prompt: _prompt, finalReport, pendingPermission: _pending, ...rest } = agent;
  const recentCalls = toolHistory
    .slice(-3)
    .map(({ name, inputSummary, outcome, durationMs }) => ({ name, inputSummary, outcome, durationMs }));
  return { ...rest, toolCount: toolHistory.length, hasReport: Boolean(finalReport), recentCalls };
}

export function toWireSession(session: Session): WireSession {
  const { foreman, workers, dispatches: _dispatches, ...rest } = session;
  return { ...rest, foreman: toWireAgent(foreman), workers: workers.map(toWireAgent) };
}
