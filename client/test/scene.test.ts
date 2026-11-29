// @vitest-environment jsdom
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { describe, expect, test, vi } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { layoutTown } from '../src/town/layout';
import { buildTown, disposeTown } from '../src/town/scene';
import { buildingSpec, COLORS } from '../src/town/style';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);

const layoutFor = (s: WireSession) => layoutTown(s.buildings.map((b) => ({ id: b.agentId, district: b.district })));
const town = (s: WireSession) => buildTown(s, layoutFor(s));
const byKind = (g: THREE.Object3D, kind: string) => {
  const out: THREE.Object3D[] = [];
  g.traverse((o) => {
    if (o.userData.kind === kind) out.push(o);
  });
  return out;
};
const meshesOf = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((x) => {
    if (x instanceof THREE.Mesh) out.push(x);
  });
  return out;
};
const materialsOf = (o: THREE.Object3D) =>
  meshesOf(o).flatMap((m) => (Array.isArray(m.material) ? m.material : [m.material])) as THREE.MeshLambertMaterial[];
const labelTexts = (g: THREE.Object3D) => byKind(g, 'districtLabel').map((l) => (l as CSS2DObject).element.textContent ?? '');
const withBuildings = (buildings: WireSession['buildings'], workers: WireSession['workers'] = []) =>
  ({ ...fixture, buildings, workers }) as WireSession;

describe('the fixture town', () => {
  const g = town(fixture);

  test('draws one plate, one hut, a pad per block and a building per worker', () => {
    expect(byKind(g, 'plate')).toHaveLength(1);
    const huts = byKind(g, 'hut');
    expect(huts).toHaveLength(1);
    expect(huts[0].userData.agentId).toBe(`main:${FIXTURE_SESSION}`);
    expect(byKind(g, 'pad')).toHaveLength(2);
    const buildings = byKind(g, 'building');
    expect(buildings.map((b) => b.userData.agentId).sort()).toEqual(fixture.workers.map((w) => w.id).sort());
  });

  test('places each building at its layout lot', () => {
    const layout = layoutFor(fixture);
    for (const b of byKind(g, 'building')) {
      const lot = layout.buildings.find((l) => l.id === b.userData.agentId)!;
      expect([b.position.x, b.position.z]).toEqual([lot.x, lot.z]);
      expect(b.userData.district).toBe(lot.district);
    }
  });

  test('built buildings are opaque, with a roof and windows', () => {
    for (const b of byKind(g, 'building')) {
      expect(b.userData.state).toBe('built');
      expect(materialsOf(b).some((m) => m.transparent)).toBe(false);
      expect(byKind(b, 'roof')).toHaveLength(1);
      expect(byKind(b, 'window').length).toBeGreaterThanOrEqual(2);
      expect(byKind(b, 'crane')).toHaveLength(0);
    }
  });

  test('district labels show built counts', () => {
    const texts = labelTexts(g);
    expect(texts).toHaveLength(2);
    expect(texts.find((t) => t.startsWith('Explore'))).toContain('3/3 built');
    expect(texts.find((t) => t.startsWith('general-purpose'))).toContain('2/2 built');
    const note = byKind(g, 'districtLabel')[0] as CSS2DObject;
    expect(note.element.className).toBe('district-note');
  });

  test('puts trees on the unclaimed block inside the plate', () => {
    expect(byKind(g, 'tree')).toHaveLength(2);
  });
});

test('scaffolds show see-through floors still to build and a crane', () => {
  const s = withBuildings(fixture.buildings.map((b, i) => (i === 0 ? { ...b, state: 'scaffold' as const } : b)));
  const scaffold = byKind(town(s), 'building').find((b) => b.userData.agentId === s.buildings[0].agentId)!;
  expect(scaffold.userData.state).toBe('scaffold');
  expect(byKind(scaffold, 'ghost')).toHaveLength(buildingSpec(s.buildings[0].agentId).floors - 1);
  for (const ghost of byKind(scaffold, 'ghost')) expect(((ghost as THREE.Mesh).material as THREE.Material).transparent).toBe(true);
  expect(byKind(scaffold, 'crane')).toHaveLength(1);
  expect(byKind(scaffold, 'roof')).toHaveLength(0);
});

test('failed buildings use the failed colour', () => {
  const s = withBuildings(fixture.buildings.map((b, i) => (i === 0 ? { ...b, state: 'failed' as const } : b)));
  const failed = byKind(town(s), 'building').find((b) => b.userData.agentId === s.buildings[0].agentId)!;
  expect(failed.userData.state).toBe('failed');
  expect(materialsOf(failed).some((m) => m.color.getHex() === new THREE.Color(COLORS.failed).getHex())).toBe(true);
});

test('an empty session draws the plate and hut only', () => {
  const g = town(withBuildings([]));
  expect(byKind(g, 'plate')).toHaveLength(1);
  expect(byKind(g, 'hut')).toHaveLength(1);
  expect(byKind(g, 'building')).toHaveLength(0);
  expect(byKind(g, 'pad')).toHaveLength(0);
  expect(byKind(g, 'districtLabel')).toHaveLength(0);
  expect(byKind(g, 'tree')).toHaveLength(0);
});

test('a building for an unknown agent or with an unknown state still draws as a scaffold', () => {
  const s = withBuildings([{ id: 'ghost', agentId: 'ghost', district: 'Explore', label: 'x', state: 'weird' as never }]);
  const [b] = byKind(town(s), 'building');
  expect(b.userData.agentId).toBe('ghost');
  expect(b.userData.state).toBe('scaffold');
});

test('odd district names do not crash and are truncated', () => {
  const s = withBuildings(
    ['grill:security', '', 'x'.repeat(40)].map((district, i) => ({
      id: `b${i}`,
      agentId: `b${i}`,
      district,
      label: district,
      state: 'built' as const,
    })),
  );
  const texts = labelTexts(town(s));
  expect(texts).toHaveLength(3);
  expect(texts.some((t) => t.startsWith('grill:security'))).toBe(true);
  expect(texts.some((t) => t.startsWith('agents'))).toBe(true);
  expect(texts.some((t) => t.startsWith('x'.repeat(24) + '…'))).toBe(true);
});

test('is deterministic', () => {
  const positions = (g: THREE.Object3D, kind: string) => byKind(g, kind).map((o) => [o.position.x, o.position.z]);
  const a = town(fixture);
  const b = town(fixture);
  expect(positions(a, 'building')).toEqual(positions(b, 'building'));
  expect(positions(a, 'tree')).toEqual(positions(b, 'tree'));
  let countA = 0;
  let countB = 0;
  a.traverse(() => countA++);
  b.traverse(() => countB++);
  expect(countA).toBe(countB);
});

test('disposeTown disposes every geometry and material', () => {
  const g = town(fixture);
  const geometries = new Set(meshesOf(g).map((m) => m.geometry));
  const spies = [...geometries].map((geo) => vi.spyOn(geo, 'dispose'));
  const mats = new Set(materialsOf(g));
  const matSpies = [...mats].map((m) => vi.spyOn(m, 'dispose'));
  disposeTown(g);
  for (const s of [...spies, ...matSpies]) expect(s).toHaveBeenCalled();
});
