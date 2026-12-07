// What an agent's name tag says, from its status and how long it has been in it.
import type { AgentStatus, WireAgent } from '../../../server/src/types';
import { type Glyph, toolGlyph } from '../icons';

export type Tone = 'working' | 'waiting' | 'checking' | 'done' | 'failed' | 'idle';
export interface TagContent {
  title: string;
  activity: string;
  elapsed?: string;
  tone: Tone;
}

const TIMED: AgentStatus[] = ['tool', 'thinking', 'waiting'];
const ELAPSED_AFTER_MS = 5000;

const two = (n: number) => String(n).padStart(2, '0');
export function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

export function tagContent(agent: WireAgent, now: number, runningWorkers = 0): TagContent {
  const title = agent.kind === 'foreman' ? 'Foreman' : agent.name;
  let activity: string;
  let tone: Tone;
  switch (agent.status) {
    case 'tool':
      activity = agent.currentTool || 'Working';
      tone = 'working';
      break;
    case 'thinking':
      activity = 'Thinking';
      tone = 'working';
      break;
    case 'waiting':
      // An auto-mode check may be a prompt or Claude Code still deciding: amber, not the red alert.
      activity = agent.permissionCheck ? 'Permission check' : 'Needs permission';
      tone = agent.permissionCheck ? 'checking' : 'waiting';
      break;
    case 'done':
      activity = 'Done';
      tone = 'done';
      break;
    case 'failed':
      activity = agent.error ? `Failed: ${agent.error}` : 'Failed';
      tone = 'failed';
      break;
    default:
      activity =
        agent.kind !== 'foreman'
          ? 'Idle'
          : runningWorkers > 0
            ? `Waiting for ${runningWorkers} worker${runningWorkers === 1 ? '' : 's'}`
            : 'Goal finished';
      tone = 'idle';
  }
  const content: TagContent = { title, activity, tone };
  const ms = now - agent.statusSince;
  if (TIMED.includes(agent.status) && ms >= ELAPSED_AFTER_MS) content.elapsed = formatElapsed(ms);
  return content;
}

// ---- label cards (design §5.4) ----

export interface CardContent {
  tone: Tone;
  title: string;
  /** District name for workers, "main agent" for the foreman. */
  chip: string;
  line?: string;
  glyphs: { glyph: Glyph; on: boolean }[];
  timer?: string;
  built?: string;
  spinner: boolean;
  /** Full card: always for the foreman and waiting or failed agents; for others only when selected. */
  expanded: boolean;
}

/** Recent tool glyphs, highlighting the last one whose glyph is the current tool's. */
function recentGlyphs(agent: WireAgent, current: Glyph | undefined): CardContent['glyphs'] {
  const glyphs = agent.recentCalls.map((c) => ({ glyph: toolGlyph(c.name), on: false }));
  if (current) {
    const i = glyphs.map((g) => g.glyph).lastIndexOf(current);
    if (i >= 0) glyphs[i].on = true;
    else glyphs.push({ glyph: current, on: true });
  }
  return glyphs;
}

export function cardContent(
  agent: WireAgent,
  ctx: { now: number; running: number; selected: boolean; built?: string; districtName?: string },
): CardContent {
  const tag = tagContent(agent, ctx.now, ctx.running);
  const foreman = agent.kind === 'foreman';
  const base = {
    tone: tag.tone,
    title: tag.title,
    chip: foreman ? 'main agent' : ctx.districtName ?? agent.type,
    timer: tag.elapsed,
    built: foreman ? ctx.built : undefined,
  };
  const working = agent.status === 'tool' || agent.status === 'thinking';
  const current: Glyph | undefined =
    agent.status === 'tool' ? toolGlyph(agent.currentTool) : agent.status === 'thinking' ? 'dots' : undefined;

  if (agent.status === 'waiting') {
    return { ...base, line: tag.activity, glyphs: [{ glyph: toolGlyph(agent.waitingFor), on: true }], spinner: false, expanded: true };
  }
  if (agent.status === 'failed') {
    return { ...base, line: tag.activity, glyphs: [], spinner: false, expanded: true };
  }
  if (foreman) {
    return { ...base, line: tag.activity, glyphs: recentGlyphs(agent, current), spinner: working, expanded: true };
  }
  if (working) {
    return ctx.selected
      ? { ...base, line: agent.assignment, glyphs: recentGlyphs(agent, current), spinner: true, expanded: true }
      : { ...base, line: undefined, glyphs: current ? [{ glyph: current, on: true }] : [], spinner: true, expanded: false };
  }
  return { ...base, line: undefined, glyphs: [], spinner: false, expanded: ctx.selected };
}
