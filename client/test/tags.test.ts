import { expect, test } from 'vitest';
import type { WireAgent } from '../../server/src/types';
import { cardContent, tagContent } from '../src/town/tags';

const agent = (a: Partial<WireAgent>): WireAgent =>
  ({ id: 'a1', kind: 'worker', type: 'Explore', name: 'Agent 2', status: 'thinking', statusSince: 0, startedAt: 0,
     filesTouched: [], toolCount: 0, hasReport: false, recentCalls: [], ...a }) as WireAgent;

test('a working agent shows its tool and, after 5 s, the elapsed time', () => {
  const a = agent({ status: 'tool', currentTool: 'Bash', statusSince: 0 });
  expect(tagContent(a, 4000)).toEqual({ title: 'Agent 2', activity: 'Bash', tone: 'working' });
  expect(tagContent(a, 65_000)).toEqual({ title: 'Agent 2', activity: 'Bash', elapsed: '1:05', tone: 'working' });
  expect(tagContent(agent({ status: 'thinking' }), 9000)).toMatchObject({ activity: 'Thinking', elapsed: '0:09', tone: 'working' });
});

test('waiting shows Needs permission with tone waiting', () => {
  expect(tagContent(agent({ status: 'waiting' }), 42_000)).toEqual({
    title: 'Agent 2',
    activity: 'Needs permission',
    elapsed: '0:42',
    tone: 'waiting',
  });
});

test('the idle foreman says Goal finished or Waiting for n workers', () => {
  const foreman = agent({ kind: 'foreman', name: 'Foreman', status: 'idle' });
  expect(tagContent(foreman, 99_000)).toEqual({ title: 'Foreman', activity: 'Goal finished', tone: 'idle' });
  expect(tagContent(foreman, 0, 3).activity).toBe('Waiting for 3 workers');
  expect(tagContent(foreman, 0, 1).activity).toBe('Waiting for 1 worker');
});

test('done and failed', () => {
  expect(tagContent(agent({ status: 'done' }), 99_000)).toEqual({ title: 'Agent 2', activity: 'Done', tone: 'done' });
  expect(tagContent(agent({ status: 'failed', error: 'killed' }), 0)).toMatchObject({ activity: 'Failed: killed', tone: 'failed' });
  expect(tagContent(agent({ status: 'failed' }), 0).activity).toBe('Failed');
});

test('elapsed past an hour is h:mm:ss', () => {
  expect(tagContent(agent({ status: 'tool', currentTool: 'Read' }), 3_725_000).elapsed).toBe('1:02:05');
});

test('a tool status without a tool name falls back to Working', () => {
  expect(tagContent(agent({ status: 'tool', currentTool: undefined }), 0).activity).toBe('Working');
});

// ---- label cards ----

const call = (name: string) => ({ name, inputSummary: name.toLowerCase() });
const ctx = { now: 60_000, running: 0, selected: false };

test('a waiting card is red with Needs permission and the wait timer', () => {
  const c = cardContent(agent({ status: 'waiting', waitingFor: 'Bash', statusSince: 18_000 }), { ...ctx, districtName: 'Explore' });
  expect(c).toMatchObject({ tone: 'waiting', title: 'Agent 2', chip: 'Explore', line: 'Needs permission', timer: '0:42', expanded: true, spinner: false });
  expect(c.glyphs).toEqual([{ glyph: 'terminal', on: true }]);
});

test('a working card shows the current tool glyph highlighted, a spinner and a timer, and adds the task line and last-3 glyphs only when selected', () => {
  const a = agent({ status: 'tool', currentTool: 'Bash', statusSince: 0, assignment: 'Summarize hook directory', recentCalls: [call('Read'), call('Grep'), call('Bash')] });
  const plain = cardContent(a, ctx);
  expect(plain).toMatchObject({ tone: 'working', chip: 'Explore', timer: '1:00', spinner: true, expanded: false, line: undefined });
  expect(plain.glyphs).toEqual([{ glyph: 'terminal', on: true }]);
  const picked = cardContent(a, { ...ctx, selected: true });
  expect(picked).toMatchObject({ expanded: true, line: 'Summarize hook directory' });
  expect(picked.glyphs).toEqual([
    { glyph: 'page', on: false },
    { glyph: 'magnifier', on: false },
    { glyph: 'terminal', on: true },
  ]);
});

test('thinking shows the dots glyph', () => {
  expect(cardContent(agent({ status: 'thinking' }), ctx).glyphs).toEqual([{ glyph: 'dots', on: true }]);
});

test('the foreman card shows focus, last-3 glyphs and built count, and turns red when it waits', () => {
  const foreman = agent({ kind: 'foreman', name: 'Foreman', status: 'idle', recentCalls: [call('Agent'), call('Edit'), call('Grep')] });
  const c = cardContent(foreman, { ...ctx, running: 3, built: '2 of 5 built' });
  expect(c).toMatchObject({ tone: 'idle', title: 'Foreman', chip: 'main agent', line: 'Waiting for 3 workers', built: '2 of 5 built', expanded: true });
  expect(c.glyphs.map((g) => g.glyph)).toEqual(['robot', 'pencil', 'magnifier']);
  expect(cardContent({ ...foreman, status: 'waiting', waitingFor: 'Write' }, ctx)).toMatchObject({ tone: 'waiting', line: 'Needs permission' });
});

test('a done card is a plain name', () => {
  expect(cardContent(agent({ status: 'done' }), ctx)).toMatchObject({ tone: 'done', title: 'Agent 2', line: undefined, glyphs: [], expanded: false, spinner: false });
});

test('unknown and mcp tools map to wrench and plug', () => {
  expect(cardContent(agent({ status: 'tool', currentTool: 'mcp__github__create_issue' }), ctx).glyphs[0].glyph).toBe('plug');
  expect(cardContent(agent({ status: 'tool', currentTool: 'Brand-New' }), ctx).glyphs[0].glyph).toBe('wrench');
});

test('an auto-mode permission check is amber, not the red permission alert', () => {
  const a = agent({ status: 'waiting', permissionCheck: true, waitingFor: 'Bash' });
  expect(tagContent(a, 42_000)).toEqual({ title: 'Agent 2', activity: 'Permission check', elapsed: '0:42', tone: 'checking' });
  expect(cardContent(a, { now: 42_000, running: 0, selected: false })).toMatchObject({ tone: 'checking', line: 'Permission check', expanded: true });
});
