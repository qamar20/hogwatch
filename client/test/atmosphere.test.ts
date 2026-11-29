import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { AMBIENT_STALE_MS, ambientActive, disposeComposer, jibAngle, releaseRenderer } from '../src/town/atmosphere';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const withStatus = (status: WireSession['workers'][number]['status'], foreman: WireSession['foreman']['status'] = 'idle'): WireSession => ({
  ...fixture,
  status: 'active',
  foreman: { ...fixture.foreman, status: foreman },
  workers: fixture.workers.map((w, i) => (i === 0 ? { ...w, status } : { ...w, status: 'done' })),
});

test('ambientActive is false when every agent is done or idle and nobody walks', () => {
  expect(ambientActive(withStatus('done'), false, fixture.lastEventAt)).toBe(false);
  expect(ambientActive(withStatus('done'), true, fixture.lastEventAt)).toBe(true);
});

test('ambientActive is true while anyone is in a tool call, thinking or waiting', () => {
  for (const s of ['tool', 'thinking', 'waiting'] as const) expect(ambientActive(withStatus(s), false, fixture.lastEventAt), s).toBe(true);
  expect(ambientActive(withStatus('done', 'waiting'), false, fixture.lastEventAt)).toBe(true);
});

test('ambientActive is false once the session has ended, even if an agent was left mid-tool', () => {
  const s = { ...withStatus('tool', 'tool'), status: 'ended' as const };
  expect(ambientActive(s, false, s.lastEventAt)).toBe(false);
});

test('ambientActive is false when nothing has happened for AMBIENT_STALE_MS (an interrupted turn)', () => {
  const s = withStatus('done', 'tool');
  expect(ambientActive(s, false, s.lastEventAt + AMBIENT_STALE_MS - 1)).toBe(true);
  expect(ambientActive(s, false, s.lastEventAt + AMBIENT_STALE_MS + 1)).toBe(false);
  expect(ambientActive(s, true, s.lastEventAt + AMBIENT_STALE_MS + 1)).toBe(true);
});

test('jibAngle stays within ±0.4 and differs between seeds', () => {
  for (let t = 0; t < 20_000; t += 137) {
    expect(Math.abs(jibAngle(t, 'a'))).toBeLessThanOrEqual(0.4);
  }
  expect(jibAngle(1000, 'a')).not.toBe(jibAngle(1000, 'b'));
});

test('disposeComposer frees every pass (bloom targets included) and then the composer', () => {
  const calls: string[] = [];
  const pass = (name: string) => ({ dispose: () => calls.push(name) });
  const composer = { passes: [pass('render'), pass('bloom'), {}, pass('output')], dispose: () => calls.push('composer') };
  disposeComposer(composer);
  expect(calls).toEqual(['render', 'bloom', 'output', 'composer']);
});

test('releaseRenderer loses the WebGL context before disposing, so rebuilds do not pile up contexts', () => {
  const calls: string[] = [];
  releaseRenderer({ forceContextLoss: () => calls.push('lose'), dispose: () => calls.push('dispose') });
  expect(calls).toEqual(['lose', 'dispose']);
});
