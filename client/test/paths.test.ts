// @vitest-environment jsdom
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { layoutTown } from '../src/town/layout';
import { MOODS } from '../src/town/moods';
import { PathLayer } from '../src/town/paths';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const layout = layoutTown(fixture.buildings.map((b) => ({ id: b.agentId, district: b.district })));
const session: WireSession = {
  ...fixture,
  workers: fixture.workers.map((w, i) => ({ ...w, status: i === 0 ? 'waiting' : i === 1 ? 'tool' : 'done' })),
};
const paths = (layer: PathLayer) => {
  const out: THREE.Mesh[] = [];
  layer.group.traverse((o) => o.userData.kind === 'path' && out.push(o as THREE.Mesh));
  return out;
};

test('PathLayer draws one path per working or waiting worker at night, red for waiting, and none by day', () => {
  const night = new PathLayer('night');
  night.sync(session, layout);
  const drawn = paths(night);
  expect(drawn).toHaveLength(2);
  const colour = (id: string) => `#${(drawn.find((p) => p.userData.agentId === id)!.material as THREE.MeshStandardMaterial).emissive.getHexString()}`;
  expect(colour(session.workers[0].id)).toBe(MOODS.night.paths!.waiting);
  expect(colour(session.workers[1].id)).toBe(MOODS.night.paths!.working);

  const day = new PathLayer('day');
  day.sync(session, layout);
  expect(paths(day)).toHaveLength(0);
});

test('a path is rebuilt when its worker changes between working and waiting, and removed when done', () => {
  const layer = new PathLayer('night');
  layer.sync(session, layout);
  const id = session.workers[1].id;
  layer.sync({ ...session, workers: session.workers.map((w) => (w.id === id ? { ...w, status: 'waiting' } : w)) }, layout);
  const p = paths(layer).find((m) => m.userData.agentId === id)!;
  expect(`#${(p.material as THREE.MeshStandardMaterial).emissive.getHexString()}`).toBe(MOODS.night.paths!.waiting);
  layer.sync({ ...session, workers: session.workers.map((w) => ({ ...w, status: 'done' })) }, layout);
  expect(paths(layer)).toHaveLength(0);
});
