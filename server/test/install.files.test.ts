import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { HOOK_EVENTS, installHooks, settingsPath, uninstallHooks } from '../src/install';

const now = new Date(2026, 10, 28, 15, 4, 5);
const forwardPath = '/repo/hook/forward.mjs';
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), 'hw-install-'));
  return { dir, path: join(dir, 'settings.json') };
};
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

test('settingsPath honours CLAUDE_CONFIG_DIR, else ~/.claude', () => {
  expect(settingsPath({ CLAUDE_CONFIG_DIR: '/x' }, '/h')).toBe('/x/settings.json');
  expect(settingsPath({}, '/h')).toBe('/h/.claude/settings.json');
});

test('install into a missing file creates it and its folder, with no backup', () => {
  const { dir } = fresh();
  const path = join(dir, 'nested', 'settings.json');
  const r = installHooks({ path, forwardPath, now });
  expect(r).toMatchObject({ status: 'installed', path });
  expect('backup' in r ? r.backup : undefined).toBeUndefined();
  expect(Object.keys(read(path).hooks)).toHaveLength(HOOK_EVENTS.length);
});

test('install backs up an existing file first, keeps formatting at 2 spaces and a final newline', () => {
  const { dir, path } = fresh();
  writeFileSync(path, '{"model":"opus"}');
  const r = installHooks({ path, forwardPath, now });
  const backup = join(dir, 'settings.json.hogwatch-backup-20261128-150405');
  expect(r).toMatchObject({ status: 'installed', backup });
  expect(readFileSync(backup, 'utf8')).toBe('{"model":"opus"}');
  const text = readFileSync(path, 'utf8');
  expect(text.endsWith('}\n')).toBe(true);
  expect(text).toContain('\n  "model": "opus"');
  expect(Object.keys(read(path))[0]).toBe('model');
});

test('a second install changes nothing and makes no backup', () => {
  const { dir, path } = fresh();
  writeFileSync(path, '{"model":"opus"}');
  installHooks({ path, forwardPath, now });
  const mtime = statSync(path).mtimeMs;
  expect(installHooks({ path, forwardPath, now }).status).toBe('unchanged');
  expect(readdirSync(dir).sort()).toEqual(['settings.json', 'settings.json.hogwatch-backup-20261128-150405']);
  expect(statSync(path).mtimeMs).toBe(mtime);
});

test('uninstall removes only our handlers, backs up, and is a no-op the second time', () => {
  const { path } = fresh();
  const original = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };
  writeFileSync(path, JSON.stringify(original));
  installHooks({ path, forwardPath, now });
  const r = uninstallHooks({ path, now: new Date(2026, 10, 28, 15, 5, 0) });
  expect(r).toMatchObject({ status: 'removed' });
  expect(r.status === 'removed' && r.backup).toBeTruthy();
  expect(read(path)).toEqual(original);
  expect(uninstallHooks({ path, now }).status).toBe('unchanged');
});

test('invalid JSON is refused untouched, with no backup', () => {
  const { dir, path } = fresh();
  writeFileSync(path, '{ // comment\n}');
  expect(installHooks({ path, forwardPath, now })).toEqual({ status: 'invalid', path, error: expect.any(String) });
  expect(readFileSync(path, 'utf8')).toBe('{ // comment\n}');
  expect(readdirSync(dir)).toEqual(['settings.json']);
});

test('a symlinked settings.json is written through and stays a symlink', () => {
  const { dir, path } = fresh();
  mkdirSync(join(dir, 'real'));
  writeFileSync(join(dir, 'real', 'settings.json'), '{}');
  symlinkSync(join(dir, 'real', 'settings.json'), path);
  const r = installHooks({ path, forwardPath, now });
  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(Object.keys(read(join(dir, 'real', 'settings.json')).hooks)).toHaveLength(HOOK_EVENTS.length);
  expect(r.status === 'installed' && r.backup).toBe(join(dir, 'settings.json.hogwatch-backup-20261128-150405'));
});

test('hooksDisabled reports disableAllHooks', () => {
  const { path } = fresh();
  writeFileSync(path, '{"disableAllHooks":true}');
  expect(installHooks({ path, forwardPath, now })).toMatchObject({ status: 'installed', hooksDisabled: true });
});

test('the file mode is kept', () => {
  const { path } = fresh();
  writeFileSync(path, '{}');
  chmodSync(path, 0o600);
  installHooks({ path, forwardPath, now });
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

test('a settings.json symlink to a missing file is refused and left as a symlink', () => {
  const { dir, path } = fresh();
  symlinkSync(join(dir, 'dotfiles', 'settings.json'), path);
  expect(installHooks({ path, forwardPath, now })).toMatchObject({
    status: 'invalid',
    error: expect.stringContaining('a symlink to a missing file'),
  });
  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(readdirSync(dir)).toEqual(['settings.json']);
});

test('a hooks value HogWatch cannot edit is refused, not reported as installed', () => {
  const { dir, path } = fresh();
  writeFileSync(path, '{"hooks":[]}');
  expect(installHooks({ path, forwardPath, now })).toMatchObject({ status: 'invalid', error: expect.stringContaining('"hooks"') });
  expect(readFileSync(path, 'utf8')).toBe('{"hooks":[]}');
  expect(readdirSync(dir)).toEqual(['settings.json']);
});

test('installing twice over an odd event value makes one change and one backup', () => {
  const { dir, path } = fresh();
  writeFileSync(path, '{"hooks":{"Stop":"x"}}');
  expect(installHooks({ path, forwardPath, now }).status).toBe('installed');
  expect(installHooks({ path, forwardPath, now: new Date(2026, 10, 28, 16, 0, 0) }).status).toBe('unchanged');
  expect(readdirSync(dir).filter((f) => f.includes('backup'))).toHaveLength(1);
});

test('a leftover temp file cannot widen the settings file mode', () => {
  const { path } = fresh();
  writeFileSync(path, '{}');
  chmodSync(path, 0o640);
  writeFileSync(`${path}.hogwatch-tmp`, 'stale', { mode: 0o666 });
  chmodSync(`${path}.hogwatch-tmp`, 0o666);
  installHooks({ path, forwardPath, now });
  expect(statSync(path).mode & 0o777).toBe(0o640);
});
