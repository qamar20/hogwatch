// Folds Claude Code hook events into town state. Pure: never mutates its input.
import { foremanId, inputSummary, isDispatchTool, parseTaskNotification, truncateStrings } from './payload';
import type { Agent, AgentStatus, EngineState, HookPayload, ReceivedEvent, Session, ToolCall } from './types';
import { applyWorkerEvent } from './workers';

export const HISTORY_CAP = 500;
export const FEED_CAP = 500;

export function createState(): EngineState {
  return { sessions: {} };
}

/** No id, or the foreman's id, means the foreman; otherwise a worker by id. */
export function findAgent(session: Session, agentId: string | undefined): Agent | undefined {
  if (!agentId || agentId === session.foreman.id) return session.foreman;
  return session.workers.find((w) => w.id === agentId);
}

/** The only way an agent's status changes: also moves statusSince when the value changes. */
export function setStatus(agent: Agent, status: AgentStatus, at: number): void {
  if (agent.status === status) return;
  agent.status = status;
  agent.statusSince = at;
}

export function pushCapped<T>(list: T[], item: T, cap: number): void {
  list.push(item);
  if (list.length > cap) list.splice(0, list.length - cap);
}

export function reduce(state: EngineState, event: ReceivedEvent): EngineState {
  const p = event?.payload as Partial<HookPayload> | undefined;
  if (!p || typeof p !== 'object' || typeof p.session_id !== 'string' || typeof p.hook_event_name !== 'string') {
    return state;
  }
  // Own keys only: an id such as 'constructor' must not resolve to Object.prototype members.
  const existing = Object.hasOwn(state.sessions, p.session_id) ? state.sessions[p.session_id] : undefined;
  if (existing?.status === 'ended' && p.hook_event_name !== 'SessionStart') return state;

  const session = existing ? structuredClone(existing) : newSession(p as HookPayload, event.receivedAt);
  const changed = apply(session, event);
  if (existing && !changed) return state;

  session.lastEventAt = event.receivedAt;
  return { ...state, sessions: { ...state.sessions, [session.id]: session } };
}

function newSession(p: HookPayload, at: number): Session {
  const cwd = typeof p.cwd === 'string' ? p.cwd : '';
  return {
    id: p.session_id,
    cwd,
    projectName: cwd.split('/').filter(Boolean).pop() ?? '',
    status: 'active',
    startedAt: at,
    lastEventAt: at,
    foreman: {
      id: foremanId(p.session_id),
      kind: 'foreman',
      type: 'main',
      name: 'Foreman',
      status: 'idle',
      statusSince: at,
      toolHistory: [],
      filesTouched: [],
      startedAt: at,
    },
    workers: [],
    buildings: [],
    tasks: [],
    feed: [],
    dispatches: [],
  };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function startWaiting(session: Session, agent: Agent, tool: string | undefined, at: number, check = false): void {
  setStatus(agent, 'waiting', at);
  agent.waitingFor = tool ?? 'tool';
  agent.permissionCheck = check || undefined;
  const item = check
    ? { at, agentId: agent.id, kind: 'checking' as const, text: `permission check: ${tool ?? 'a tool'}` }
    : { at, agentId: agent.id, kind: 'waiting' as const, text: `needs permission: ${tool ?? 'a tool'}` };
  pushCapped(session.feed, item, FEED_CAP);
}

/** Applies one event to an already-copied session. Returns whether anything changed. */
function apply(session: Session, event: ReceivedEvent): boolean {
  const p = event.payload;
  const at = event.receivedAt;
  switch (p.hook_event_name) {
    case 'SessionStart':
      if (str(p.model)) session.model = str(p.model);
      if (session.status === 'ended') {
        // claude --resume reuses the session id
        session.status = 'active';
        session.endedAt = undefined;
      }
      return true;

    case 'UserPromptSubmit':
      if (str(p.prompt_id)) session.turnPromptId = str(p.prompt_id);
      if (parseTaskNotification(p.prompt)) return applyWorkerEvent(session, event);
      setStatus(session.foreman, 'thinking', at);
      return true;

    case 'PreToolUse':
      return toolStarted(session, event);

    case 'PostToolUse':
      return toolEnded(session, event, 'ok');
    case 'PostToolUseFailure':
      return toolEnded(session, event, 'failed');
    case 'PermissionDenied':
      return toolEnded(session, event, 'denied');

    case 'PermissionRequest': {
      const agent = findAgent(session, str(p.agent_id));
      if (!agent) return false;
      // Auto mode reviews most calls and approves them without asking: only a permission_prompt
      // Notification shows the user is really being asked.
      if (p.permission_mode === 'auto') {
        agent.pendingPermission = str(p.tool_name) ?? 'tool';
        return true;
      }
      startWaiting(session, agent, str(p.tool_name), at);
      return true;
    }

    case 'Notification': {
      if (p.notification_type !== 'permission_prompt') return false;
      // Notifications carry no agent id: every agent with a request under review is now waiting on the user.
      let changed = false;
      for (const agent of [session.foreman, ...session.workers]) {
        if (!agent.pendingPermission || agent.status === 'done' || agent.status === 'failed') continue;
        startWaiting(session, agent, agent.pendingPermission, at, true);
        agent.pendingPermission = undefined;
        changed = true;
      }
      return changed;
    }

    case 'Stop':
      // The async forwarder can deliver a turn's Stop after the next turn has begun.
      if (str(p.prompt_id) && session.turnPromptId && p.prompt_id !== session.turnPromptId) return false;
      setStatus(session.foreman, 'idle', at);
      session.foreman.waitingFor = undefined;
      session.foreman.pendingPermission = undefined;
      session.foreman.permissionCheck = undefined;
      session.foreman.currentTool = undefined;
      if (str(p.last_assistant_message) !== undefined) session.foreman.finalReport = str(p.last_assistant_message);
      return true;

    case 'StopFailure':
      setStatus(session.foreman, 'failed', at);
      session.foreman.error = str(p.error) ?? 'failed';
      return true;

    case 'SessionEnd':
      session.status = 'ended';
      session.endedAt = at;
      return true;

    case 'SubagentStart':
    case 'SubagentStop':
    case 'TaskCreated':
    case 'TaskCompleted':
      return applyWorkerEvent(session, event);

    default:
      return false; // Notification and unknown events
  }
}

const settled = (agent: Agent) => agent.status === 'done' || agent.status === 'failed';

function toolStarted(session: Session, event: ReceivedEvent): boolean {
  const p = event.payload;
  const at = event.receivedAt;
  const agent = findAgent(session, str(p.agent_id));
  const toolUseId = str(p.tool_use_id);
  if (!agent || !toolUseId) return false;
  if (agent.toolHistory.some((c) => c.toolUseId === toolUseId)) return false;
  const name = str(p.tool_name) ?? 'tool';
  pushCapped(agent.toolHistory, newCall(toolUseId, name, p.tool_input, at), HISTORY_CAP);
  if (!settled(agent)) {
    agent.currentTool = name;
    if (!agent.waitingFor) setStatus(agent, 'tool', at); // a PermissionRequest can arrive before its PreToolUse
  }
  if (isDispatchTool(name)) applyWorkerEvent(session, event);
  return true;
}

function toolEnded(session: Session, event: ReceivedEvent, outcome: ToolCall['outcome']): boolean {
  const p = event.payload;
  const at = event.receivedAt;
  const agent = findAgent(session, str(p.agent_id));
  if (!agent) return false;
  const toolUseId = str(p.tool_use_id);
  const name = str(p.tool_name) ?? 'tool';

  if (toolUseId) {
    let call = agent.toolHistory.find((c) => c.toolUseId === toolUseId);
    if (!call) {
      // The async forwarder can deliver a call's end before its start.
      call = newCall(toolUseId, name, p.tool_input, at);
      pushCapped(agent.toolHistory, call, HISTORY_CAP);
    }
    call.outcome = outcome;
    if (typeof p.duration_ms === 'number') call.durationMs = p.duration_ms;

    const filePath = (p.tool_input as { file_path?: unknown } | undefined)?.file_path;
    if ((name === 'Write' || name === 'Edit') && typeof filePath === 'string' && !agent.filesTouched.includes(filePath)) {
      agent.filesTouched.push(filePath);
    }
    if (isDispatchTool(name)) applyWorkerEvent(session, event);
  } else if (outcome !== 'denied') {
    return false; // a denial still ends the wait without an id
  }

  // Only the tool that asked for permission ends the wait, not a parallel call finishing.
  if (agent.waitingFor && (outcome === 'denied' || name === agent.waitingFor)) {
    agent.waitingFor = undefined;
    agent.permissionCheck = undefined;
  }
  if (agent.pendingPermission && (outcome === 'denied' || name === agent.pendingPermission)) agent.pendingPermission = undefined;
  if (settled(agent)) return true; // a late event must not reopen a finished agent

  const open = agent.toolHistory.filter((c) => !c.outcome);
  if (agent.waitingFor) {
    setStatus(agent, 'waiting', at);
  } else if (open.length > 0) {
    setStatus(agent, 'tool', at);
    agent.currentTool = open[open.length - 1].name;
  } else {
    setStatus(agent, 'thinking', at);
    agent.currentTool = undefined;
  }
  return true;
}

function newCall(toolUseId: string, name: string, input: unknown, at: number): ToolCall {
  return { toolUseId, name, inputSummary: inputSummary(name, input), input: truncateStrings(input), startedAt: at };
}
