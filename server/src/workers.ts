// Worker lifecycle: dispatches, links, start/resume/stop, task notifications, tasks.
// Called by the reducer on an already-copied session; mutates it and reports change.
import { parseTaskNotification } from './payload';
import { FEED_CAP, findAgent, pushCapped, setStatus } from './reducer';
import type { Agent, Dispatch, ReceivedEvent, Session } from './types';

const PROMPT_MAX = 4000;
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export function applyWorkerEvent(session: Session, event: ReceivedEvent): boolean {
  const p = event.payload;
  const at = event.receivedAt;
  switch (p.hook_event_name) {
    case 'PreToolUse':
      ensureDispatch(session, event);
      return true;
    case 'PostToolUse': {
      const dispatch = ensureDispatch(session, event);
      const agentId = str((p.tool_response as { agentId?: unknown } | undefined)?.agentId);
      if (!dispatch || !agentId) return true;
      dispatch.agentId = agentId;
      const worker = session.workers.find((w) => w.id === agentId);
      if (worker) applyDispatch(session, worker, dispatch);
      return true;
    }
    case 'PostToolUseFailure': {
      const dispatch = ensureDispatch(session, event);
      if (!dispatch) return true;
      pushCapped(
        session.feed,
        { at, agentId: dispatch.launchedBy, kind: 'failed', text: `could not start: ${dispatch.description}` },
        FEED_CAP,
      );
      return true;
    }
    case 'SubagentStart':
      return subagentStarted(session, event);
    case 'SubagentStop':
      return subagentStopped(session, event);
    case 'UserPromptSubmit':
      return taskNotification(session, event);
    case 'TaskCreated':
    case 'TaskCompleted':
      return taskEvent(session, event);
    default:
      return false;
  }
}

function ensureDispatch(session: Session, event: ReceivedEvent): Dispatch | undefined {
  const p = event.payload;
  const toolUseId = str(p.tool_use_id);
  if (!toolUseId) return undefined;
  const existing = session.dispatches.find((d) => d.toolUseId === toolUseId);
  if (existing) return existing;
  // PostToolUse also carries tool_input, so a dispatch can be built from whichever arrives first.
  const input = (p.tool_input ?? {}) as Record<string, unknown>;
  const dispatch: Dispatch = {
    toolUseId,
    subagentType: str(input.subagent_type) ?? null,
    description: str(input.description) ?? '',
    prompt: (str(input.prompt) ?? '').slice(0, PROMPT_MAX),
    launchedBy: findAgent(session, str(p.agent_id))?.id ?? str(p.agent_id) ?? session.foreman.id,
  };
  session.dispatches.push(dispatch);
  return dispatch;
}

const joinedText = (type: string, description?: string) =>
  description ? `joined as ${type}: ${description}` : `joined as ${type}`;

function applyDispatch(session: Session, worker: Agent, dispatch: Dispatch): void {
  worker.dispatchToolUseId = dispatch.toolUseId;
  worker.assignment = dispatch.description || undefined;
  worker.prompt = dispatch.prompt || undefined;
  if (dispatch.launchedBy !== session.foreman.id) worker.parentId = dispatch.launchedBy;
  const building = session.buildings.find((b) => b.agentId === worker.id);
  if (building && dispatch.description) building.label = dispatch.description;
  const joined = session.feed.find((f) => f.agentId === worker.id && f.kind === 'joined');
  if (joined && joined.text === joinedText(worker.type)) joined.text = joinedText(worker.type, dispatch.description);
}

function subagentStarted(session: Session, event: ReceivedEvent): boolean {
  const id = str(event.payload.agent_id);
  if (!id) return false;
  const building = () => session.buildings.find((b) => b.agentId === id);

  const known = session.workers.find((w) => w.id === id);
  if (known) {
    // Resumed after waiting for its own subagent.
    setStatus(known, 'thinking', event.receivedAt);
    known.endedAt = undefined;
    const b = building();
    if (b) b.state = 'scaffold';
    const lastFinished = session.feed.findLastIndex((f) => f.agentId === id && f.kind === 'finished');
    if (lastFinished >= 0) session.feed.splice(lastFinished, 1);
    return true;
  }

  const type = str(event.payload.agent_type) || 'agent';
  const worker: Agent = {
    id,
    kind: 'worker',
    type,
    name: `Agent ${session.workers.length + 1}`,
    status: 'thinking',
    statusSince: event.receivedAt,
    toolHistory: [],
    filesTouched: [],
    startedAt: event.receivedAt,
  };
  session.workers.push(worker);
  session.buildings.push({ id, agentId: id, district: type, label: type, state: 'scaffold' });
  pushCapped(session.feed, { at: event.receivedAt, agentId: id, kind: 'joined', text: joinedText(type) }, FEED_CAP);
  const dispatch = session.dispatches.find((d) => d.agentId === id);
  if (dispatch) applyDispatch(session, worker, dispatch);
  return true;
}

function finish(session: Session, worker: Agent, at: number): void {
  // A completion notice and SubagentStop can arrive in either order; finish once.
  if (worker.status === 'done') return;
  setStatus(worker, 'done', at);
  worker.currentTool = undefined;
  worker.waitingFor = undefined;
  worker.pendingPermission = undefined;
  worker.permissionCheck = undefined;
  worker.endedAt = at;
  const b = session.buildings.find((x) => x.agentId === worker.id);
  if (b) b.state = 'built';
  pushCapped(session.feed, { at, agentId: worker.id, kind: 'finished', text: 'finished. Read the report' }, FEED_CAP);
}

function subagentStopped(session: Session, event: ReceivedEvent): boolean {
  const p = event.payload;
  const worker = session.workers.find((w) => w.id === str(p.agent_id));
  if (!worker) return false; // phantom stop: no matching SubagentStart (see docs/architecture.md)
  finish(session, worker, event.receivedAt);
  if (str(p.last_assistant_message) !== undefined) worker.finalReport = str(p.last_assistant_message);
  if (str(p.agent_transcript_path)) worker.transcriptPath = str(p.agent_transcript_path);
  return true;
}

function taskNotification(session: Session, event: ReceivedEvent): boolean {
  const note = parseTaskNotification(event.payload.prompt);
  if (!note) return false;
  setStatus(session.foreman, 'thinking', event.receivedAt);
  const worker = session.workers.find((w) => w.id === note.taskId);
  if (!worker) return true;
  if (note.status === 'completed') {
    if (worker.status !== 'done') finish(session, worker, event.receivedAt);
    return true;
  }
  const status = note.status || 'unknown';
  setStatus(worker, 'failed', event.receivedAt);
  worker.currentTool = undefined;
  worker.endedAt = event.receivedAt;
  worker.error = status;
  const b = session.buildings.find((x) => x.agentId === worker.id);
  if (b) b.state = 'failed';
  pushCapped(
    session.feed,
    { at: event.receivedAt, agentId: worker.id, kind: 'failed', text: `ended: ${status}` },
    FEED_CAP,
  );
  return true;
}

function taskEvent(session: Session, event: ReceivedEvent): boolean {
  const p = event.payload;
  const id = str(p.task_id);
  if (!id) return false;
  let task = session.tasks.find((t) => t.id === id);
  if (!task) {
    task = { id, subject: str(p.task_subject) ?? '', status: 'pending' };
    session.tasks.push(task);
  }
  if (p.hook_event_name === 'TaskCompleted') task.status = 'completed';
  return true;
}
