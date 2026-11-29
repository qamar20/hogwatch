// The mood's light: tone mapping, sky, hemisphere and key light with soft shadows, and (at
// night) bloom. Plus the small pure rules for ambient motion.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { WireSession } from '../../../server/src/types';
import type { Mood } from '../state/mood';
import type { TownLayout } from './layout';
import { MOODS } from './moods';
import { seededRandom } from './style';

export const AMBIENT_FPS = 30;
const JIB_SWING = 0.4;
const JIB_PERIOD_MS = 8000;

/** Ambient motion (cranes, smoke, clouds, path pulse) runs only while something is happening. */
/** No ambient motion once nothing has happened for this long: a turn the user interrupted leaves agents "working". */
/** EffectComposer.dispose frees only its own targets: each pass (bloom's mip chain) needs its own dispose. */
export function disposeComposer(composer: { passes: { dispose?: () => void }[]; dispose: () => void }): void {
  for (const pass of composer.passes) pass.dispose?.();
  composer.dispose();
}

/** Drops the WebGL context now rather than at GC, so mood rebuilds never hit the browser's context limit. */
export function releaseRenderer(renderer: { forceContextLoss: () => void; dispose: () => void }): void {
  renderer.forceContextLoss();
  renderer.dispose();
}

export const AMBIENT_STALE_MS = 5 * 60_000;

export function ambientActive(session: WireSession, robotsMoving: boolean, now: number): boolean {
  if (robotsMoving) return true;
  if (session.status === 'ended' || now - session.lastEventAt > AMBIENT_STALE_MS) return false;
  return [session.foreman, ...session.workers].some((a) => a.status === 'tool' || a.status === 'thinking' || a.status === 'waiting');
}

/** A crane jib's swing at `now`: ±0.4 rad over about 8 s, phase-shifted per crane. */
export function jibAngle(now: number, seed: string): number {
  const phase = seededRandom(seed)() * Math.PI * 2;
  return JIB_SWING * Math.sin((now / JIB_PERIOD_MS) * Math.PI * 2 + phase);
}

export interface Atmosphere {
  sun: THREE.DirectionalLight;
  /** Fits the shadow camera around the town. */
  fit(bounds: TownLayout['bounds']): void;
  resize(width: number, height: number): void;
  render(camera: THREE.Camera): void;
  dispose(): void;
}

function skyTexture(stops: [number, string][]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 450;
  const g = canvas.getContext('2d');
  if (g) {
    const grd = g.createRadialGradient(360, 140, 20, 360, 200, 520);
    for (const [stop, color] of stops) grd.addColorStop(stop, color);
    g.fillStyle = grd;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function applyMood(scene: THREE.Scene, renderer: THREE.WebGLRenderer, mood: Mood, size: { width: number; height: number }, camera: THREE.Camera): Atmosphere {
  const m = MOODS[mood];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = m.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const sky = m.sky ? skyTexture(m.sky) : undefined;
  scene.background = sky ?? null;
  const hemi = new THREE.HemisphereLight(m.hemisphere.sky, m.hemisphere.ground, m.hemisphere.intensity);
  const sun = new THREE.DirectionalLight(m.key.color, m.key.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 4;
  scene.add(hemi, sun, sun.target);

  let composer: EffectComposer | undefined;
  if (m.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.width, size.height), m.bloom.strength, m.bloom.radius, m.bloom.threshold));
    composer.addPass(new OutputPass());
  }

  return {
    sun,
    fit(bounds) {
      const cx = (bounds.minX + bounds.maxX) / 2;
      const cz = (bounds.minZ + bounds.maxZ) / 2;
      const half = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 6;
      const [kx, ky, kz] = m.key.position;
      const dir = new THREE.Vector3(kx, ky, kz).normalize();
      sun.position.set(cx, 0, cz).addScaledVector(dir, half * 3);
      sun.target.position.set(cx, 0, cz);
      const cam = sun.shadow.camera;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.near = 1;
      cam.far = half * 6;
      cam.updateProjectionMatrix();
    },
    resize(width, height) {
      composer?.setSize(width, height);
    },
    render(cam) {
      if (composer) composer.render();
      else renderer.render(scene, cam);
    },
    dispose() {
      scene.remove(hemi, sun, sun.target);
      sun.shadow.map?.dispose();
      sky?.dispose();
      if (composer) disposeComposer(composer);
    },
  };
}
