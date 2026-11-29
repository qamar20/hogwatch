// @vitest-environment jsdom
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { BuildingLayer } from '../src/town/buildings';
import { layoutTown } from '../src/town/layout';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const layoutFor = (s: WireSession) => layoutTown(s.buildings.map((b) => ({ id: b.agentId, district: b.district })));
const first = fixture.buildings[0].agentId;
const withState = (state: 'scaffold' | 'built' | 'failed', id = first): WireSession => ({
  ...fixture,
  buildings: fixture.buildings.map((b) => (b.agentId === id ? { ...b, state } : b)),
});
const groups = (layer: BuildingLayer) => layer.group.children.filter((c) => c.userData.kind === 'building');
const groupOf = (layer: BuildingLayer, id: string) => groups(layer).find((g) => g.userData.agentId === id)!;

test('sync adds one group per building at its lot', () => {
  const layer = new BuildingLayer();
  const layout = layoutFor(fixture);
  layer.sync(fixture, layout, 0);
  expect(groups(layer)).toHaveLength(5);
  for (const lot of layout.buildings) {
    const g = groupOf(layer, lot.id);
    expect([g.position.x, g.position.z]).toEqual([lot.x, lot.z]);
    expect(g.userData.state).toBe('built');
  }
});

test('sync keeps the same group object for unchanged buildings', () => {
  const layer = new BuildingLayer();
  layer.sync(fixture, layoutFor(fixture), 0);
  const before = groups(layer);
  const children = before.map((g) => [...g.children]);
  const copy = structuredClone(fixture);
  layer.sync(copy, layoutFor(copy), 10);
  const after = groups(layer);
  after.forEach((g, i) => {
    expect(g).toBe(before[i]);
    expect(g.children).toEqual(children[i]);
  });
});

test('a building that finishes rises; tick reports it until done', () => {
  const layer = new BuildingLayer();
  const scaffold = withState('scaffold');
  layer.sync(scaffold, layoutFor(scaffold), 0);
  expect(layer.tick(0, false)).toBe(false);
  layer.sync(fixture, layoutFor(fixture), 1000);
  const g = groupOf(layer, first);
  expect(g.userData.state).toBe('built');
  expect(layer.tick(1000, false)).toBe(true);
  expect(g.scale.y).toBeCloseTo(0.05, 5);
  expect(layer.tick(1350, false)).toBe(true);
  expect(g.scale.y).toBeGreaterThan(0.05);
  expect(layer.tick(1700, false)).toBe(false);
  expect(g.scale.y).toBe(1);
});

test('reduced motion: a finished building appears at full height', () => {
  const layer = new BuildingLayer();
  const scaffold = withState('scaffold');
  layer.sync(scaffold, layoutFor(scaffold), 0);
  layer.sync(fixture, layoutFor(fixture), 1000);
  expect(layer.tick(1000, true)).toBe(false);
  expect(groupOf(layer, first).scale.y).toBe(1);
});

test('a resumed building returns to scaffold without rising', () => {
  const layer = new BuildingLayer();
  layer.sync(fixture, layoutFor(fixture), 0);
  const scaffold = withState('scaffold');
  layer.sync(scaffold, layoutFor(scaffold), 500);
  const g = groupOf(layer, first);
  expect(g.userData.state).toBe('scaffold');
  expect(layer.tick(500, false)).toBe(false);
  expect(g.scale.y).toBe(1);
});

test('a building opened already built does not rise', () => {
  const layer = new BuildingLayer();
  layer.sync(fixture, layoutFor(fixture), 0);
  expect(layer.tick(0, false)).toBe(false);
});

test('sync removes groups for buildings that disappear', () => {
  const layer = new BuildingLayer();
  layer.sync(fixture, layoutFor(fixture), 0);
  const fewer = { ...fixture, buildings: fixture.buildings.slice(1) };
  layer.sync(fewer, layoutFor(fewer), 10);
  expect(groups(layer).map((g) => g.userData.agentId)).not.toContain(first);
  expect(groups(layer)).toHaveLength(4);
});

test('pick finds the agent id from any child mesh', () => {
  const layer = new BuildingLayer();
  layer.sync(fixture, layoutFor(fixture), 0);
  let mesh: THREE.Object3D | undefined;
  groupOf(layer, first).traverse((o) => {
    if (!mesh && o instanceof THREE.Mesh) mesh = o;
  });
  expect(layer.pick(mesh!)).toBe(first);
  expect(layer.pick(new THREE.Object3D())).toBeUndefined();
});
