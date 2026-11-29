// @vitest-environment jsdom
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { building, foremanRobot, hq, materials } from '../src/town/parts';
import { MOODS } from '../src/town/moods';
import { buildingSpec } from '../src/town/style';
import { makeRobot, setRobotStatus } from '../src/town/workers';

const byKind = (g: THREE.Object3D, kind: string) => {
  const out: THREE.Object3D[] = [];
  g.traverse((o) => o.userData.kind === kind && out.push(o));
  return out;
};
const colors = { wall: '#f4efe6', roof: '#4f74b3' };
const tall = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((c) => `agent-${c}`).find((id) => buildingSpec(id).floors >= 2)!;
const height = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y;

test('a scaffold shows one ghost box per floor still to build and a crane with a jib', () => {
  const g = building(materials(), tall, 'scaffold', 'Explore', colors);
  expect(byKind(g, 'ghost')).toHaveLength(buildingSpec(tall).floors - 1);
  const crane = byKind(g, 'crane');
  expect(crane).toHaveLength(1);
  expect(byKind(crane[0], 'jib')).toHaveLength(1);
});

test('a built building has windows, a roof and no ghosts', () => {
  const g = building(materials(), tall, 'built', 'Explore', colors);
  expect(byKind(g, 'window').length).toBeGreaterThan(0);
  expect(byKind(g, 'roof')).toHaveLength(1);
  expect(byKind(g, 'ghost')).toHaveLength(0);
  expect(byKind(g, 'crane')).toHaveLength(0);
});

test('at night some windows of a built building glow; by day none do', () => {
  const lit = (mood: 'day' | 'night') =>
    byKind(building(materials(mood), tall, 'built', 'Explore', colors, mood), 'window').filter(
      (w) => ((w as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.getHex() !== 0,
    ).length;
  expect(lit('day')).toBe(0);
  expect(lit('night')).toBeGreaterThan(0);
});

test('the HQ has a flag, a signboard and smoke, and is the hut for picking', () => {
  const g = hq(materials(), 'main:s1');
  expect(g.userData).toMatchObject({ kind: 'hut', agentId: 'main:s1' });
  for (const kind of ['flag', 'signboard', 'smoke']) expect(byKind(g, kind).length, kind).toBeGreaterThan(0);
});

test('the foreman robot is bigger than a worker robot', () => {
  const ratio = height(foremanRobot(materials())) / height(makeRobot('#4f74b3'));
  expect(ratio).toBeGreaterThanOrEqual(1.3);
});

test('setRobotStatus: waiting turns the visor red, a tool call shows the wrench', () => {
  const robot = makeRobot('#4f74b3');
  const visor = () => ((byKind(robot, 'visor')[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString();
  const wrench = () => byKind(robot, 'wrench')[0].visible;
  setRobotStatus(robot, 'waiting', 'day');
  expect(`#${visor()}`).toBe(MOODS.day.alert);
  expect(wrench()).toBe(false);
  setRobotStatus(robot, 'tool', 'night');
  expect(`#${visor()}`).toBe(MOODS.night.visor);
  expect(wrench()).toBe(true);
});

test('materials are MeshStandardMaterial and glow is emissive', () => {
  const paint = materials();
  expect(paint('#ffffff')).toBeInstanceOf(THREE.MeshStandardMaterial);
  const glow = paint.glow('#ffbf69', 0.9);
  expect(glow.emissive.getHexString()).toBe('ffbf69');
  expect(glow.emissiveIntensity).toBe(0.9);
});
