// Shared types for the HogWatch engine and the browser client.

/** A Claude Code hook payload, as POSTed by hook/forward.mjs. Unknown fields are kept. */
export type HookPayload = { hook_event_name: string; session_id: string; [k: string]: unknown };

/** A payload as accepted by the server: numbered and time-stamped on arrival. */
export interface ReceivedEvent {
  seq: number;
  receivedAt: number;
  payload: HookPayload;
}

export type AgentStatus = 'thinking' | 'tool' | 'waiting' | 'idle' | 'done' | 'failed';

export interface ToolCall {
  toolUseId: string;
  name: string;
  inputSummary: string;
  input: unknown;
  startedAt: number;
  durationMs?: number;
  outcome?: 'ok' | 'failed' | 'denied';
}

export interface Agent {
  id: string;
  kind: 'foreman' | 'worker';
  type: string;
  name: string;
  parentId?: string;
  dispatchToolUseId?: string;
  assignment?: string;
  prompt?: string;
  status: AgentStatus;
  /** When `status` last changed (server receive time). */
  statusSince: number;
  currentTool?: string;
  toolHistory: ToolCall[];
  filesTouched: string[];
  startedAt: number;
  endedAt?: number;
  finalReport?: string;
  transcriptPath?: string;
  error?: string;
  /** Tool name of a pending permission request; set from PermissionRequest until that tool ends. */
  waitingFor?: string;
  /** The wait is an auto-mode permission check: Claude Code may be prompting, or still deciding on its own. */
  permissionCheck?: boolean;
  /** Auto mode: tool name of a PermissionRequest under review, not yet shown to the user. */
  pendingPermission?: string;
}

export interface Building {
  id: string;
  agentId: string;
  district: string;
  label: string;
  state: 'scaffold' | 'built' | 'failed';
}

export interface Task {
  id: string;
  subject: string;
  status: 'pending' | 'completed';
}

export interface FeedItem {
  at: number;
  agentId: string;
  kind: 'joined' | 'finished' | 'failed' | 'waiting' | 'checking';
  text: string;
}

/** A subagent launch seen as PreToolUse(Agent); linked to its worker by PostToolUse(Agent). */
export interface Dispatch {
  toolUseId: string;
  subagentType: string | null;
  description: string;
  prompt: string;
  launchedBy: string;
  agentId?: string;
}

export interface Session {
  id: string;
  cwd: string;
  projectName: string;
  model?: string;
  status: 'active' | 'ended';
  startedAt: number;
  endedAt?: number;
  lastEventAt: number;
  foreman: Agent;
  workers: Agent[];
  buildings: Building[];
  tasks: Task[];
  feed: FeedItem[];
  dispatches: Dispatch[];
  /** prompt_id of the main agent's current turn; a Stop for an older turn is ignored. */
  turnPromptId?: string;
}

export interface EngineState {
  sessions: Record<string, Session>;
}

/** What the browser gets: no tool history, prompt or report (fetched per agent on demand). */
/** A tool call as the roster and label cards show it: no tool input. */
export interface RecentCall {
  name: string;
  inputSummary: string;
  outcome?: ToolCall['outcome'];
  durationMs?: number;
}

export type WireAgent = Omit<Agent, 'toolHistory' | 'prompt' | 'finalReport' | 'pendingPermission'> & {
  toolCount: number;
  hasReport: boolean;
  /** The last 3 tool calls, oldest first. */
  recentCalls: RecentCall[];
};

export type WireSession = Omit<Session, 'foreman' | 'workers' | 'dispatches'> & {
  foreman: WireAgent;
  workers: WireAgent[];
};

export type ServerMessage =
  | { type: 'snapshot'; sessions: WireSession[] }
  | { type: 'session'; session: WireSession };
