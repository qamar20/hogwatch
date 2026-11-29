// @vitest-environment jsdom
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { buildGround, groundKey, updateNoteCounts } from '../src/town/ground';
import { layoutTown } from '../src/town/layout';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const layoutFor = (s: WireSession) => layoutTown(s.buildings.map((b) => ({ id: b.agentId, district: b.district })));
const byKind = (g: THREE.Object3D, kind: string) => {
  const out: THREE.Object3D[] = [];
  g.traverse((o) => {
    if (o.userData.kind === kind) out.push(o);
  });
  return out;
};

test('buildGround draws plate, hut, pads, trees and notes but no buildings', () => {
  const g = buildGround(fixture, layoutFor(fixture));
  expect(byKind(g, 'plate')).toHaveLength(1);
  expect(byKind(g, 'hut')).toHaveLength(1);
  expect(byKind(g, 'pad')).toHaveLength(2);
  expect(byKind(g, 'tree')).toHaveLength(2);
  expect(byKind(g, 'districtLabel')).toHaveLength(2);
  expect(byKind(g, 'building')).toHaveLength(0);
});

test('groundKey ignores building states and changes when a block is added', () => {
  const layout = layoutFor(fixture);
  const scaffolds = { ...fixture, buildings: fixture.buildings.map((b) => ({ ...b, state: 'scaffold' as const })) };
  expect(groundKey(layoutFor(scaffolds))).toBe(groundKey(layout));
  const more = Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, district: 'Explore' }));
  expect(groundKey(layoutTown([...layout.buildings, ...more]))).not.toBe(groundKey(layout));
});

test('updateNoteCounts rewrites counts in place', () => {
  const layout = layoutFor(fixture);
  const g = buildGround(fixture, layout);
  const before = byKind(g, 'districtLabel') as CSS2DObject[];
  const explore = before.find((n) => n.userData.district === 'Explore')!;
  expect(explore.element.textContent).toContain('3/3 built');
  const firstExplore = fixture.buildings.find((b) => b.district === 'Explore')!.agentId;
  const changed = {
    ...fixture,
    buildings: fixture.buildings.map((b) => (b.agentId === firstExplore ? { ...b, state: 'scaffold' as const } : b)),
  };
  updateNoteCounts(g, changed, layout);
  const after = byKind(g, 'districtLabel') as CSS2DObject[];
  expect(after.find((n) => n.userData.district === 'Explore')).toBe(explore);
  expect(explore.element.textContent).toContain('2/3 built');
});
