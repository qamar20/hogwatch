// Isometric orthographic camera. Zoom 1 means BASE_PX screen pixels per world unit.
import * as THREE from 'three';
import type { TownLayout } from './layout';

export const ISO = { azimuth: Math.PI / 4, elevation: Math.atan(1 / Math.SQRT2) };
export const BASE_PX = 20;
export const ZOOM_MIN = 0.15;
export const ZOOM_MAX = 4;
/** Zoom a town opens at: close enough that label cards in a district stand apart. */
export const DEFAULT_ZOOM = 1.675;
/** Height of the box that fitting keeps in view: the tallest building plus its roof. */
export const BOX_HEIGHT = 6;
const DISTANCE = 200;

export function isoDirection(): THREE.Vector3 {
  const { azimuth: a, elevation: e } = ISO;
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
}

export function resizeCamera(camera: THREE.OrthographicCamera, viewport: { width: number; height: number }): void {
  const w = viewport.width / BASE_PX;
  const h = viewport.height / BASE_PX;
  camera.left = -w / 2;
  camera.right = w / 2;
  camera.top = h / 2;
  camera.bottom = -h / 2;
  camera.updateProjectionMatrix();
}

/** A camera looking at `target` (default: the origin) from the isometric direction. */
export function makeCamera(
  viewport: { width: number; height: number },
  target: THREE.Vector3 = new THREE.Vector3(),
): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, DISTANCE * 4);
  resizeCamera(camera, viewport);
  aimCamera(camera, target);
  return camera;
}

/** Moves the camera so it looks at `target` from the isometric direction. */
export function aimCamera(camera: THREE.OrthographicCamera, target: THREE.Vector3): void {
  camera.position.copy(isoDirection().multiplyScalar(DISTANCE).add(target));
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** The point to aim at so the town's box is centred on screen. */
export function fitTarget(bounds: TownLayout['bounds']): THREE.Vector3 {
  return new THREE.Vector3((bounds.minX + bounds.maxX) / 2, BOX_HEIGHT / 2, (bounds.minZ + bounds.maxZ) / 2);
}

/** Zoom at which the town's box (ground to BOX_HEIGHT) fits the viewport with a margin. */
export function fitZoom(
  bounds: TownLayout['bounds'],
  viewport: { width: number; height: number },
  margin = 1.15,
): number {
  const camera = makeCamera(viewport);
  const toView = camera.matrixWorldInverse;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const x of [bounds.minX, bounds.maxX])
    for (const y of [0, BOX_HEIGHT])
      for (const z of [bounds.minZ, bounds.maxZ]) {
        const p = new THREE.Vector3(x, y, z).applyMatrix4(toView);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
  const width = Math.max(maxX - minX, 1);
  const height = Math.max(maxY - minY, 1);
  return Math.min(viewport.width / BASE_PX / (width * margin), viewport.height / BASE_PX / (height * margin));
}

/** Where a newly shown town opens: DEFAULT_ZOOM, centred on the town like a fit. */
export function initialView(bounds: TownLayout['bounds']): { zoom: number; target: THREE.Vector3 } {
  return { zoom: DEFAULT_ZOOM, target: fitTarget(bounds) };
}
