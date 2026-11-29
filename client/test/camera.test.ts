import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BASE_PX, clampZoom, DEFAULT_ZOOM, fitTarget, fitZoom, initialView, ISO, makeCamera, ZOOM_MAX, ZOOM_MIN } from '../src/town/camera';

const viewport = { width: 1200, height: 800 };
const empty = { minX: -4.5, maxX: 4.5, minZ: -4.5, maxZ: 4.5 };

test('makeCamera looks at the origin from the isometric direction', () => {
  const camera = makeCamera(viewport);
  const dir = camera.position.clone().normalize();
  const e = ISO.elevation;
  const a = ISO.azimuth;
  expect(dir.x).toBeCloseTo(Math.cos(e) * Math.sin(a), 5);
  expect(dir.y).toBeCloseTo(Math.sin(e), 5);
  expect(dir.z).toBeCloseTo(Math.cos(e) * Math.cos(a), 5);
  const look = camera.getWorldDirection(new THREE.Vector3());
  expect(look.dot(dir)).toBeCloseTo(-1, 5);
});

test('one zoom unit is BASE_PX screen pixels per world unit', () => {
  const camera = makeCamera(viewport);
  expect(camera.right - camera.left).toBeCloseTo(viewport.width / BASE_PX, 5);
  expect(camera.top - camera.bottom).toBeCloseTo(viewport.height / BASE_PX, 5);
});

test('fitZoom grows for a bigger viewport and shrinks for bigger bounds', () => {
  const town = { minX: -20, maxX: 10, minZ: -20, maxZ: 10 };
  expect(fitZoom(town, { width: 2400, height: 1600 })).toBeGreaterThan(fitZoom(town, viewport));
  expect(fitZoom({ minX: -60, maxX: 30, minZ: -60, maxZ: 30 }, viewport)).toBeLessThan(fitZoom(town, viewport));
});

test('fitZoom of the empty town is finite and positive', () => {
  const z = fitZoom(empty, viewport);
  expect(Number.isFinite(z)).toBe(true);
  expect(z).toBeGreaterThan(0);
});

test('a fitted town fits the viewport', () => {
  const town = { minX: -20, maxX: 10, minZ: -20, maxZ: 10 };
  const zoom = fitZoom(town, viewport);
  const camera = makeCamera(viewport);
  camera.zoom = zoom;
  camera.position.add(fitTarget(town));
  expect(fitTarget(town).toArray()).toEqual([-5, 3, -5]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  for (const x of [town.minX, town.maxX])
    for (const y of [0, 6])
      for (const z of [town.minZ, town.maxZ]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
      }
});

test('clampZoom keeps zoom within [0.15, 4]', () => {
  expect([ZOOM_MIN, ZOOM_MAX]).toEqual([0.15, 4]);
  expect(clampZoom(0.01)).toBe(0.15);
  expect(clampZoom(99)).toBe(4);
  expect(clampZoom(1.5)).toBe(1.5);
});

test('aimCamera keeps the isometric direction and looks at the target', async () => {
  const { aimCamera } = await import('../src/town/camera');
  const camera = makeCamera(viewport);
  const target = new THREE.Vector3(12, 3, -7);
  aimCamera(camera, target);
  const offset = camera.position.clone().sub(target).normalize();
  const before = makeCamera(viewport).position.clone().normalize();
  expect(offset.distanceTo(before)).toBeLessThan(1e-9);
  const look = camera.getWorldDirection(new THREE.Vector3());
  expect(look.dot(offset)).toBeCloseTo(-1, 6);
});

test('a newly shown town opens at 167.5% (shown as 168%), centred like a fit', () => {
  const bounds = { minX: -10, maxX: 12, minZ: -8, maxZ: 9 };
  const view = initialView(bounds);
  expect(DEFAULT_ZOOM).toBe(1.675);
  expect(Math.round(view.zoom * 100)).toBe(168);
  expect(view.target.equals(fitTarget(bounds))).toBe(true);
});
