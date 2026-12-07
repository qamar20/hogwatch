import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { feedLines, groupSessions, sessionLabel } from '../src/state/feed';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);

test('feedLines names workers, the foreman and unknown agents', () => {
  const lines = feedLines(fixture);
  expect(lines.find((l) => l.kind === 'joined')).toMatchObject({
    name: 'Agent 1',
    text: 'joined as Explore: Summarize docs directory',
  });
  expect(lines.find((l) => l.agentId === fixture.foreman.id)).toMatchObject({ name: 'Foreman', kind: 'waiting' });
  const odd = { ...fixture, feed: [{ at: 1, agentId: 'zz9876543210', kind: 'failed' as const, text: 'could not start: x' }] };
  expect(feedLines(odd)[0]).toMatchObject({ name: 'zz98765', text: 'could not start: x', hasReport: false });
});

test('feedLines marks finished lines with a report and drops the duplicate phrase', () => {
  const finished = feedLines(fixture).filter((l) => l.kind === 'finished');
  expect(finished).toHaveLength(5);
  expect(finished.every((l) => l.hasReport)).toBe(true);
  expect(finished[0].text).toBe('finished.');
  const noReport: WireSession = { ...fixture, workers: fixture.workers.map((w) => ({ ...w, hasReport: false })) };
  expect(feedLines(noReport).filter((l) => l.kind === 'finished').every((l) => !l.hasReport)).toBe(true);
});

test('feedLines keeps server order and has unique keys', () => {
  const lines = feedLines(fixture);
  expect(lines.map((l) => l.at)).toEqual(fixture.feed.map((f) => f.at));
  expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
});

test('groupSessions groups by project, newest first', () => {
  const s = (id: string, lastEventAt: number, projectName: string) => ({ id, lastEventAt, projectName }) as WireSession;
  const groups = groupSessions([s('a', 1, 'p1'), s('b', 5, 'p2'), s('c', 3, 'p1'), s('d', 2, '')]);
  expect(groups.map((g) => [g.project, g.sessions.map((x) => x.id)])).toEqual([
    ['p2', ['b']],
    ['p1', ['c', 'a']],
    ['session', ['d']],
  ]);
});

test('a killed worker reads "Agent 1 ended: killed", without the name twice', () => {
  const killed: WireSession = {
    ...fixture,
    feed: [{ at: 1, agentId: fixture.workers[0].id, kind: 'failed', text: 'ended: killed' }],
  };
  const [line] = feedLines(killed);
  expect(`${line.name} ${line.text}`).toBe('Agent 1 ended: killed');
});

test('feed keys stay the same when the oldest line is dropped at the cap', () => {
  const lines = feedLines(fixture);
  const dropped = feedLines({ ...fixture, feed: fixture.feed.slice(1) });
  expect(dropped.map((l) => l.key)).toEqual(lines.slice(1).map((l) => l.key));
});

test('back-to-back identical permission lines fold into one with a count; a different tool or agent starts a new line', () => {
  const w = fixture.workers[0].id;
  const other = fixture.workers[1].id;
  const wait = (at: number, agentId: string, tool: string) => ({ at, agentId, kind: 'waiting' as const, text: `needs permission: ${tool}` });
  const s = {
    ...fixture,
    feed: [wait(1, w, 'Edit'), wait(2, w, 'Edit'), wait(3, w, 'Edit'), wait(4, other, 'Edit'), wait(5, w, 'Edit'), wait(6, w, 'Write')],
  };
  const lines = feedLines(s);
  expect(lines.map((l) => [l.agentId, l.text, l.count])).toEqual([
    [w, 'needs permission: Edit', 3],
    [other, 'needs permission: Edit', 1],
    [w, 'needs permission: Edit', 1],
    [w, 'needs permission: Write', 1],
  ]);
  // The folded line keeps its first key, so it stays put as the count grows.
  expect(lines[0].key).toBe(feedLines({ ...s, feed: s.feed.slice(0, 1) })[0].key);
  expect(lines[0].at).toBe(3);
});

test('finished and joined lines never fold', () => {
  const w = fixture.workers[0].id;
  const s = { ...fixture, feed: [1, 2].map((at) => ({ at, agentId: w, kind: 'finished' as const, text: 'finished.' })) };
  expect(feedLines(s)).toHaveLength(2);
});

test('session picker labels carry the start date and time, with the year only when it differs', () => {
  const at = new Date(2026, 11, 5, 14, 51).getTime();
  const s = { ...fixture, projectName: 'buddy-3d', startedAt: at };
  expect(sessionLabel(s, new Date(2026, 11, 7, 20, 46).getTime(), 'en-GB')).toBe('buddy-3d, Sat 5 Dec, 14:51');
  expect(sessionLabel(s, new Date(2027, 0, 2, 9, 0).getTime(), 'en-GB')).toBe('buddy-3d, Sat, 5 Dec 2026, 14:51');
});
