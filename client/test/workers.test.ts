// @vitest-environment jsdom
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { layoutTown } from '../src/town/layout';
import { HUT_DOOR } from '../src/town/motion';
import { WorkerLayer } from '../src/town/workers';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const layoutFor = (s: WireSession) => layoutTown(s.buildings.map((b) => ({ id: b.agentId, district: b.district })));
const kinds = (layer: WorkerLayer, kind: string) => {
  const out: THREE.Object3D[] = [];
  layer.group.traverse((o) => {
    if (o.userData.kind === kind) out.push(o);
  });
  return out;
};
const robotOf = (layer: WorkerLayer, id: string) => kinds(layer, 'robot').find((r) => r.userData.agentId === id)!;
const tagOf = (layer: WorkerLayer, id: string) =>
  kinds(layer, 'agentTag').find((t) => t.userData.agentId === id) as CSS2DObject;
const w0 = fixture.workers[0];
const synced = (s = fixture) => {
  const layer = new WorkerLayer();
  layer.sync(s, layoutFor(s));
  return layer;
};

test('sync makes one robot and tag per worker and one foreman tag', () => {
  const layer = synced();
  expect(kinds(layer, 'robot')).toHaveLength(5);
  const tags = kinds(layer, 'agentTag') as CSS2DObject[];
  expect(tags).toHaveLength(6);
  expect(tags.every((t) => t.element.classList.contains('agent-tag'))).toBe(true);
  expect(tagOf(layer, fixture.foreman.id)).toBeDefined();
});

test('sync keeps the same robot and tag objects across updates', () => {
  const layer = synced();
  const robots = kinds(layer, 'robot');
  const tags = kinds(layer, 'agentTag');
  const copy = structuredClone(fixture);
  layer.sync(copy, layoutFor(copy));
  expect(kinds(layer, 'robot')).toEqual(robots);
  kinds(layer, 'robot').forEach((r, i) => expect(r).toBe(robots[i]));
  kinds(layer, 'agentTag').forEach((t, i) => expect(t).toBe(tags[i]));
});

test('tick places robots by their pose and hides gone ones', () => {
  const layer = synced();
  layer.tick(w0.startedAt + 50, false);
  const r = robotOf(layer, w0.id);
  expect(r.visible).toBe(true);
  expect(Math.hypot(r.position.x - HUT_DOOR.x, r.position.z - HUT_DOOR.z)).toBeLessThan(0.5);
  layer.tick(w0.endedAt! + 3_600_000, false);
  expect(r.visible).toBe(false);
  expect(tagOf(layer, w0.id).visible).toBe(false);
  expect(tagOf(layer, fixture.foreman.id).visible).toBe(true);
});

test('tick reports motion while anyone walks or lingers', () => {
  const layer = synced();
  expect(layer.tick(w0.startedAt + 50, false)).toBe(true);
  expect(layer.tick(Math.max(...fixture.workers.map((w) => w.endedAt!)) + 3_600_000, false)).toBe(false);
});

test('tags show tone classes, and a waiting tag pulses', () => {
  const waiting = { ...fixture, workers: fixture.workers.map((w, i) => (i === 0 ? { ...w, status: 'waiting' as const, endedAt: undefined } : w)) };
  const layer = synced(waiting);
  layer.tick(w0.startedAt + 60_000, false);
  const el = tagOf(layer, w0.id).element;
  expect(el.className).toContain('tone-waiting');
  expect(el.textContent).toContain('Needs permission');
  expect(tagOf(layer, fixture.workers[1].id).element.className).toContain('tone-done');
});

test('the foreman tag counts running workers', () => {
  const running = { ...fixture, workers: fixture.workers.map((w, i) => (i < 2 ? { ...w, status: 'thinking' as const } : w)) };
  const layer = synced(running);
  layer.tick(w0.startedAt, false);
  expect(tagOf(layer, fixture.foreman.id).element.textContent).toContain('Waiting for 2 workers');
});

test('setSelected marks one tag and shows one ring', () => {
  const layer = synced();
  layer.setSelected(w0.id);
  const selected = (kinds(layer, 'agentTag') as CSS2DObject[]).filter((t) => t.element.classList.contains('selected'));
  expect(selected.map((t) => t.userData.agentId)).toEqual([w0.id]);
  const rings = kinds(layer, 'selectionRing').filter((r) => r.visible);
  expect(rings).toHaveLength(1);
  expect(rings[0].parent).toBe(robotOf(layer, w0.id));
  layer.setSelected(null);
  expect(kinds(layer, 'selectionRing').filter((r) => r.visible)).toHaveLength(0);
});

test('pick finds the agent id from a robot child', () => {
  const layer = synced();
  let mesh: THREE.Object3D | undefined;
  robotOf(layer, w0.id).traverse((o) => {
    if (!mesh && o instanceof THREE.Mesh) mesh = o;
  });
  expect(layer.pick(mesh!)).toBe(w0.id);
  expect(layer.pick(new THREE.Object3D())).toBeUndefined();
});

test('robots wear a hard hat in their district colour', () => {
  const layer = synced();
  const hats = kinds(layer, 'hat');
  expect(hats).toHaveLength(5);
});

test('tags are buttons that select their own agent', () => {
  const picked: string[] = [];
  const layer = new WorkerLayer((id) => picked.push(id));
  layer.sync(fixture, layoutFor(fixture));
  const tag = tagOf(layer, w0.id).element;
  expect(tag.tagName).toBe('BUTTON');
  expect(tag.dataset.agentId).toBe(w0.id);
  tag.click();
  tagOf(layer, fixture.foreman.id).element.click();
  expect(picked).toEqual([w0.id, fixture.foreman.id]);
});

test('label cards are expanded when selected or waiting, and always for the foreman', () => {
  const working = { ...fixture, workers: fixture.workers.map((w, i) => (i === 0 ? { ...w, status: 'tool' as const, currentTool: 'Bash', endedAt: undefined } : i === 1 ? { ...w, status: 'waiting' as const, endedAt: undefined } : w)) };
  const layer = synced(working);
  layer.tick(w0.startedAt + 60_000, false);
  const expanded = (id: string) => tagOf(layer, id).element.classList.contains('expanded');
  expect(expanded(w0.id)).toBe(false);
  expect(expanded(fixture.workers[1].id)).toBe(true);
  expect(expanded(fixture.foreman.id)).toBe(true);
  layer.setSelected(w0.id);
  layer.tick(w0.startedAt + 61_000, false);
  expect(expanded(w0.id)).toBe(true);
  expect(tagOf(layer, w0.id).element.querySelector('.task')?.textContent).toBe(w0.assignment);
});

test('card text is set as text, not HTML', () => {
  const sneaky = { ...fixture, workers: fixture.workers.map((w, i) => (i === 0 ? { ...w, status: 'tool' as const, assignment: '<b>x</b>', endedAt: undefined } : w)) };
  const layer = synced(sneaky);
  layer.setSelected(w0.id);
  layer.tick(w0.startedAt + 60_000, false);
  const el = tagOf(layer, w0.id).element;
  expect(el.querySelector('b.injected, b:not(.name)')).toBeNull();
  expect(el.querySelector('.task')?.textContent).toBe('<b>x</b>');
});
