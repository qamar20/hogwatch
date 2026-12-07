import { expect, test } from 'vitest';
import type { WireAgent, WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { rosterView } from '../src/state/roster';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const none = { selectedId: null, expanded: new Set<string>(), collapsed: new Set<string>() };
const worker = (id: string, a: Partial<WireAgent>): WireAgent => ({ ...fixture.workers[0], id, name: id, parentId: undefined, ...a });
const session = (workers: WireAgent[], foreman: Partial<WireAgent> = {}): WireSession => ({
  ...fixture,
  foreman: { ...fixture.foreman, status: 'idle', ...foreman },
  workers,
});
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

test('the foreman card is always first and expanded by default', () => {
  const v = rosterView(session([worker('w1', { status: 'waiting', statusSince: 1 })], { status: 'waiting' }), none);
  expect(v.foreman).toMatchObject({ id: fixture.foreman.id, level: 'default' });
  expect(ids(v.waiting)).toEqual(['w1']);
});

test('waiting cards come oldest wait first, working most recently started first, done collapsed', () => {
  const v = rosterView(
    session([
      worker('w1', { status: 'waiting', statusSince: 30 }),
      worker('w2', { status: 'waiting', statusSince: 10 }),
      worker('w3', { status: 'tool', startedAt: 5 }),
      worker('w4', { status: 'thinking', startedAt: 50 }),
      worker('w5', { status: 'done', endedAt: 60 }),
      worker('w6', { status: 'failed', endedAt: 70 }),
    ]),
    none,
  );
  expect(ids(v.waiting)).toEqual(['w2', 'w1']);
  expect(ids(v.working)).toEqual(['w4', 'w3']);
  expect(ids(v.done)).toEqual(['w6', 'w5']);
  expect(v.waiting.every((c) => c.level === 'default') && v.working.every((c) => c.level === 'default')).toBe(true);
  expect(v.done.every((c) => c.level === 'collapsed')).toBe(true);
});

test("a waiting subagent appears in Waiting with its parent name and is listed in its parent's subagents", () => {
  const v = rosterView(session([worker('p', { status: 'tool', name: 'Agent 4' }), worker('c', { status: 'waiting', parentId: 'p' })]), none);
  expect(v.waiting).toEqual([{ id: 'c', level: 'default', parentName: 'Agent 4', subagents: [] }]);
  expect(v.working[0].subagents).toEqual(['c']);
});

test('needYou counts waiting workers, waiting subagents and a waiting foreman', () => {
  const v = rosterView(
    session([worker('p', { status: 'tool' }), worker('c', { status: 'waiting', parentId: 'p' }), worker('w', { status: 'waiting' })], { status: 'waiting' }),
    none,
  );
  expect(v.needYou).toBe(3);
  expect(v.total).toBe(3);
});

test('selecting an agent makes its card full; a user-collapsed card stays collapsed until selected', () => {
  const s = session([worker('w1', { status: 'tool' }), worker('w2', { status: 'done' })]);
  expect(rosterView(s, { ...none, selectedId: 'w2' }).done[0].level).toBe('full');
  expect(rosterView(s, { ...none, expanded: new Set(['w1']) }).working[0].level).toBe('full');
  const collapsed = { ...none, collapsed: new Set(['w1']) };
  expect(rosterView(s, collapsed).working[0].level).toBe('collapsed');
  expect(rosterView(s, { ...collapsed, selectedId: 'w1' }).working[0].level).toBe('full');
});

test('30 agents in 6 districts keep a stable order', () => {
  const workers = Array.from({ length: 30 }, (_, i) =>
    worker(`w${i}`, {
      type: `type${i % 6}`,
      status: i % 5 === 0 ? 'waiting' : i % 3 === 0 ? 'done' : 'tool',
      statusSince: (i * 7919) % 101,
      startedAt: (i * 104729) % 97,
      endedAt: i % 3 === 0 ? i : undefined,
      parentId: i > 20 ? `w${i - 20}` : undefined,
    }),
  );
  const a = rosterView(session(workers), none);
  const b = rosterView(session([...workers].reverse()), none);
  expect(a).toEqual(b);
  expect(a.waiting.length + a.working.length + a.done.length).toBe(30);
  const since = a.waiting.map((c) => workers.find((w) => w.id === c.id)!.statusSince);
  expect([...since].sort((x, y) => x - y)).toEqual(since);
});

test('an auto-mode permission check is listed with the working agents and does not count as "need you"', () => {
  const v = rosterView(
    session([worker('w1', { status: 'waiting', permissionCheck: true, statusSince: 1 }), worker('w2', { status: 'waiting', statusSince: 2 })], {
      status: 'waiting',
      permissionCheck: true,
    }),
    none,
  );
  expect(ids(v.waiting)).toEqual(['w2']);
  expect(ids(v.working)).toEqual(['w1']);
  expect(v.needYou).toBe(1);
});
