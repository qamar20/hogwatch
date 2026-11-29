// `hogwatch install` / `uninstall`: register the forwarder hook in Claude Code's user settings.
// The transform is pure; only handlers whose command ends with MARK are ever touched.
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const HOOK_EVENTS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'StopFailure',
] as const;

export const TOOL_EVENTS = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied'] as const;

export const MARK = '# hogwatch';

export type Settings = Record<string, unknown>;
type Group = { matcher?: string; hooks?: unknown[]; [k: string]: unknown };

export function hookCommand(forwardPath: string): string {
  return `node "${forwardPath}" ${MARK}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isOurs = (h: unknown) => isObject(h) && typeof h.command === 'string' && h.command.endsWith(MARK);

export function removeHooks(settings: Settings): Settings {
  if (!isObject(settings.hooks)) return settings;
  const hooks: Record<string, unknown> = {};
  let changed = false;
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) {
      hooks[event] = groups;
      continue;
    }
    const kept: unknown[] = [];
    let eventChanged = false;
    for (const group of groups) {
      if (!isObject(group) || !Array.isArray(group.hooks) || !group.hooks.some(isOurs)) {
        kept.push(group);
        continue;
      }
      eventChanged = true;
      const rest = group.hooks.filter((h) => !isOurs(h));
      if (rest.length) kept.push({ ...group, hooks: rest });
    }
    if (eventChanged) changed = true;
    if (kept.length || !eventChanged) hooks[event] = eventChanged ? kept : groups;
  }
  if (!changed) return settings;
  const { hooks: _old, ...others } = settings;
  if (!Object.keys(hooks).length) return others;
  // Keep `hooks` where it was among the other keys.
  const out: Settings = {};
  for (const key of Object.keys(settings)) out[key] = key === 'hooks' ? hooks : settings[key];
  return out;
}

export function addHooks(settings: Settings, command: string): Settings {
  const base = removeHooks(settings);
  if (base.hooks !== undefined && !isObject(base.hooks)) return base; // not ours to reshape
  const hooks: Record<string, unknown> = { ...((base.hooks as Record<string, unknown>) ?? {}) };
  for (const event of HOOK_EVENTS) {
    const existing = hooks[event];
    if (existing !== undefined && !Array.isArray(existing)) continue;
    const group: Group = (TOOL_EVENTS as readonly string[]).includes(event)
      ? { matcher: '*', hooks: [{ type: 'command', command, async: true }] }
      : { hooks: [{ type: 'command', command, async: true }] };
    hooks[event] = [...((existing as unknown[]) ?? []), group];
  }
  return { ...base, hooks };
}

/** Any HogWatch handler present; with `command`, every event has exactly one, with that command. */
export function hasHooks(settings: Settings, command?: string): boolean {
  if (!isObject(settings.hooks)) return false;
  const hooks = settings.hooks;
  const ours = (event: string) =>
    Array.isArray(hooks[event])
      ? (hooks[event] as unknown[]).flatMap((g) => (isObject(g) && Array.isArray(g.hooks) ? g.hooks.filter(isOurs) : []))
      : [];
  if (command === undefined) return Object.keys(hooks).some((e) => ours(e).length > 0);
  return HOOK_EVENTS.every((e) => {
    const found = ours(e) as { command: string; async?: boolean }[];
    return found.length === 1 && found[0].command === command && found[0].async === true;
  });
}

// ---- files ----

export function settingsPath(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  return env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'settings.json') : join(home, '.claude', 'settings.json');
}

export type ChangeResult =
  | { status: 'installed' | 'removed'; path: string; backup?: string; hooksDisabled: boolean }
  | { status: 'unchanged'; path: string; hooksDisabled: boolean }
  | { status: 'invalid'; path: string; error: string };

const two = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) =>
  `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;

type Loaded = { ok: true; settings: Settings; raw?: string; target: string; mode?: number } | { ok: false; error: string };

function isDanglingLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink() && !existsSync(path);
  } catch {
    return false;
  }
}

function load(path: string): Loaded {
  if (isDanglingLink(path)) {
    return { ok: false, error: `it is a symlink to a missing file (${resolve(dirname(path), readlinkSync(path))})` };
  }
  if (!existsSync(path)) return { ok: true, settings: {}, target: path };
  const target = realpathSync(path); // write through a symlink, never replace it
  const raw = readFileSync(target, 'utf8');
  const mode = statSync(target).mode & 0o777;
  if (!raw.trim()) return { ok: true, settings: {}, raw, target, mode };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return { ok: false, error: 'its top level is not a JSON object' };
    return { ok: true, settings: parsed, raw, target, mode };
  } catch (e) {
    return { ok: false, error: `it is not valid JSON (${(e as Error).message})` };
  }
}

function backupOf(path: string, now: Date): string {
  const base = `${path}.hogwatch-backup-${stamp(now)}`;
  let candidate = base;
  for (let n = 2; existsSync(candidate); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

function change(
  path: string,
  now: Date,
  transform: (s: Settings) => Settings | null | { refuse: string },
  status: 'installed' | 'removed',
): ChangeResult {
  const loaded = load(path);
  if (!loaded.ok) return { status: 'invalid', path, error: loaded.error };
  const hooksDisabled = loaded.settings.disableAllHooks === true;
  const next = transform(loaded.settings);
  if (next && 'refuse' in next) return { status: 'invalid', path, error: next.refuse as string };
  // Nothing to do, including when odd shapes leave the transform with nothing it may change.
  if (!next || JSON.stringify(next) === JSON.stringify(loaded.settings)) return { status: 'unchanged', path, hooksDisabled };

  mkdirSync(dirname(loaded.target), { recursive: true });
  const tmp = `${loaded.target}.hogwatch-tmp`;
  const mode = loaded.mode ?? 0o600;
  rmSync(tmp, { force: true }); // a leftover from a failed run must not lend its mode
  let renamed = false;
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode, flag: 'wx' });
    chmodSync(tmp, mode);
    let backup: string | undefined;
    if (loaded.raw !== undefined) {
      backup = backupOf(path, now);
      copyFileSync(loaded.target, backup);
    }
    renameSync(tmp, loaded.target);
    renamed = true;
    return { status, path, backup, hooksDisabled };
  } finally {
    if (!renamed) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // leave it; the next run clears it
      }
    }
  }
}

export function installHooks(opts: { path: string; forwardPath: string; now?: Date }): ChangeResult {
  const command = hookCommand(opts.forwardPath);
  return change(
    opts.path,
    opts.now ?? new Date(),
    (s) => {
      if (s.hooks !== undefined && !isObject(s.hooks)) return { refuse: 'its "hooks" value is not an object, so HogWatch cannot add to it' };
      return hasHooks(s, command) ? null : addHooks(s, command);
    },
    'installed',
  );
}

export function uninstallHooks(opts: { path: string; now?: Date }): ChangeResult {
  return change(opts.path, opts.now ?? new Date(), (s) => (hasHooks(s) ? removeHooks(s) : null), 'removed');
}
