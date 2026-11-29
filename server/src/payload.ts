// Small helpers for reading hook payloads.

const SUMMARY_MAX = 120;

const SUMMARY_FIELD: Record<string, string> = {
  Bash: 'command',
  Read: 'file_path',
  Write: 'file_path',
  Edit: 'file_path',
  Grep: 'pattern',
  Glob: 'pattern',
  Agent: 'description',
  Task: 'description',
  ToolSearch: 'query',
};

/** The main agent has no agent_id in hook payloads; give it a stable, session-unique id. */
export function foremanId(sessionId: string): string {
  return `main:${sessionId}`;
}

/** The subagent tool; 'Task' is its name before Claude Code 2.1.63. */
export function isDispatchTool(name: unknown): boolean {
  return name === 'Agent' || name === 'Task';
}

/** One short line describing a tool call, for labels and the inspector. */
export function inputSummary(toolName: string, input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const record = input as Record<string, unknown>;
  const field = SUMMARY_FIELD[toolName];
  let text = field && typeof record[field] === 'string' ? (record[field] as string) : undefined;
  if (text === undefined) text = Object.values(record).find((v): v is string => typeof v === 'string');
  return (text ?? '').slice(0, SUMMARY_MAX);
}

const MAX_DEPTH = 20;

/** Deep copy with every string longer than `max` cut to `max` characters plus '…',
 * and anything nested deeper than 20 levels replaced by '…'. */
export function truncateStrings(value: unknown, max = 2000, depth = 0): unknown {
  if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…` : value;
  if (value && typeof value === 'object') {
    if (depth >= MAX_DEPTH) return '…';
    if (Array.isArray(value)) return value.map((v) => truncateStrings(v, max, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = truncateStrings(v, max, depth + 1);
    return out;
  }
  return value;
}

const tag = (text: string, name: string): string | undefined =>
  new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim();

/** Reads the `<task-notification>` prompt Claude Code sends when a subagent's result arrives. */
export function parseTaskNotification(
  prompt: unknown,
): { taskId: string; toolUseId?: string; status: string } | null {
  if (typeof prompt !== 'string' || !prompt.startsWith('<task-notification>')) return null;
  const taskId = tag(prompt, 'task-id');
  if (!taskId) return null;
  const result: { taskId: string; toolUseId?: string; status: string } = {
    taskId,
    status: tag(prompt, 'status') ?? '',
  };
  const toolUseId = tag(prompt, 'tool-use-id');
  if (toolUseId) result.toolUseId = toolUseId;
  return result;
}
