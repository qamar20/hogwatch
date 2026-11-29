import { expect, test } from 'vitest';
import { HOOK_EVENTS, addHooks, hasHooks, hookCommand, removeHooks, type Settings } from '../src/install';

const cmd = hookCommand('/repo/hook/forward.mjs');
const handler = (command: string) => ({ type: 'command', command, async: true });
const hooksOf = (s: Settings) => s.hooks as Record<string, { matcher?: string; hooks: { command: string }[] }[]>;

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

test('hookCommand quotes the path and ends with the mark', () => {
  expect(cmd).toBe('node "/repo/hook/forward.mjs" # hogwatch');
});

test('addHooks registers all 15 events, async, with matcher "*" only on tool events', () => {
  const hooks = hooksOf(addHooks({}, cmd));
  expect(Object.keys(hooks)).toEqual([...HOOK_EVENTS]);
  expect(HOOK_EVENTS).toHaveLength(15);
  expect(hooks.PreToolUse).toEqual([{ matcher: '*', hooks: [handler(cmd)] }]);
  expect(hooks.Stop).toEqual([{ hooks: [handler(cmd)] }]);
});

test('own hooks and other settings are kept, and uninstall restores them exactly', () => {
  const input: Settings = {
    model: 'opus',
    permissions: { allow: ['Bash(ls)'] },
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'lint.sh' }] }],
      Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    },
  };
  const added = addHooks(input, cmd);
  expect(hooksOf(added).PreToolUse).toHaveLength(2);
  expect(hooksOf(added).PreToolUse[0].matcher).toBe('Bash');
  expect(JSON.stringify(removeHooks(added))).toBe(JSON.stringify(input));
});

test('adding twice, or from a moved repo, leaves one set with the latest path', () => {
  const hooks = hooksOf(addHooks(addHooks({}, cmd), hookCommand('/moved/hook/forward.mjs')));
  for (const event of HOOK_EVENTS) {
    const commands = hooks[event].flatMap((g) => g.hooks.map((h) => h.command));
    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain('/moved/');
  }
});

test('removeHooks drops emptied groups, events and the hooks key, but keeps a group shared with an owner handler', () => {
  const shared: Settings = {
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'mine.sh' }, handler(cmd)] }] },
  };
  expect(removeHooks(shared)).toEqual({
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'mine.sh' }] }] },
  });
  expect(removeHooks(addHooks({}, cmd))).toEqual({});
});

test('hasHooks', () => {
  expect(hasHooks({})).toBe(false);
  const added = addHooks({}, cmd);
  expect(hasHooks(added)).toBe(true);
  expect(hasHooks(added, cmd)).toBe(true);
  expect(hasHooks(added, hookCommand('/other/hook/forward.mjs'))).toBe(false);
  const { Stop: _stop, ...rest } = hooksOf(added);
  expect(hasHooks({ hooks: rest }, cmd)).toBe(false);
});

test('inputs are not mutated', () => {
  const input = deepFreeze({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } });
  expect(() => removeHooks(deepFreeze(addHooks(input, cmd)))).not.toThrow();
});

test('unexpected shapes are left alone', () => {
  const odd: Settings = { hooks: { Stop: 'nonsense' } };
  expect(() => removeHooks(odd)).not.toThrow();
  expect(hooksOf(removeHooks(odd)).Stop).toBe('nonsense');
  const added = addHooks(odd, cmd);
  expect(hooksOf(added).Stop).toBe('nonsense');
  expect(Object.keys(hooksOf(added))).toHaveLength(15);
  expect(hasHooks(added, cmd)).toBe(false);
});
