// Renders one session's town from three long-lived layers (ground, buildings, workers) that are
// updated in place. Frames run only while something moves; tag timers refresh once a second.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { WireSession } from '../../../server/src/types';
import type { Mood } from '../state/mood';
import { ambientActive, AMBIENT_FPS, applyMood, type Atmosphere, jibAngle, releaseRenderer } from './atmosphere';
import { BuildingLayer } from './buildings';
import { aimCamera, BASE_PX, clampZoom, fitTarget, fitZoom, initialView, ISO, makeCamera, resizeCamera } from './camera';
import { buildGround, groundKey, updateNoteCounts } from './ground';
import { layoutTown, ROAD, type TownLayout } from './layout';
import { MOODS } from './moods';
import { disposeTown, tagged } from './parts';
import { PathLayer } from './paths';
import { WorkerLayer } from './workers';

interface View {
  renderer: THREE.WebGLRenderer;
  labels: CSS2DRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  target: THREE.Vector3;
  size: { width: number; height: number };
  ground?: THREE.Group;
  groundKey?: string;
  buildings: BuildingLayer;
  workers: WorkerLayer;
  paths: PathLayer;
  atmosphere: Atmosphere;
  clouds?: THREE.Group;
  layout?: TownLayout;
  reducedMotion: boolean;
  wake(): void;
}

const CLICK_SLOP_PX = 4;
const isShown = (o: THREE.Object3D | null): boolean => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};
const hasTimers = (s: WireSession) =>
  [s.foreman, ...s.workers].some((a) => a.status === 'tool' || a.status === 'thinking' || a.status === 'waiting');

/** Day only: a few clouds that drift slowly across the back of the town. */
function makeClouds(mood: Mood): THREE.Group | undefined {
  const color = MOODS[mood].cloud;
  if (!color) return undefined;
  const group = tagged(new THREE.Group(), 'clouds');
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1 });
  const puff = new THREE.SphereGeometry(1, 14, 10);
  [[-14, 9, -18, 1.3], [6, 10, -22, 1.0], [-24, 8, -6, 0.9]].forEach(([x, y, z, scale], n) => {
    const cloud = tagged(new THREE.Group(), 'cloud', { baseX: x, speed: 0.0004 + n * 0.00012 });
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(puff, material);
      p.position.set(i * 1.2 - 1.8, (i % 2) * 0.35, (i % 3) * 0.3);
      p.scale.set(1 + (i % 2) * 0.3, 0.75, 1);
      p.castShadow = true;
      cloud.add(p);
    }
    cloud.position.set(x, y, z);
    cloud.scale.setScalar(scale);
    group.add(cloud);
  });
  return group;
}

export function TownView({
  session,
  selectedAgentId,
  onSelectAgent,
  mood = 'day',
}: {
  session: WireSession;
  selectedAgentId: string | null;
  onSelectAgent(agentId: string | null): void;
  /** Fixed for the component's life: the parent re-creates the view when the mood changes. */
  mood?: Mood;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<View>();
  const latest = useRef({ session, onSelectAgent });
  latest.current = { session, onSelectAgent };
  const fittedFor = useRef<string>();
  const [zoom, setZoom] = useState(1);

  // One renderer and one set of layers for the component's life.
  useEffect(() => {
    const el = host.current!;
    const size = { width: el.clientWidth || 1, height: el.clientHeight || 1 };
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size.width, size.height);
    const labels = new CSS2DRenderer();
    labels.setSize(size.width, size.height);
    labels.domElement.className = 'labels';
    el.append(renderer.domElement, labels.domElement);

    const scene = new THREE.Scene();
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const target = new THREE.Vector3();
    const camera = makeCamera(size, target);
    const atmosphere = applyMood(scene, renderer, mood, size, camera);

    const buildings = new BuildingLayer(mood);
    const workers = new WorkerLayer((id) => latest.current.onSelectAgent(id), mood);
    const paths = new PathLayer(mood);
    const clouds = makeClouds(mood);
    scene.add(buildings.group, workers.group, paths.group);
    if (clouds) scene.add(clouds);
    let frame = 0;
    let ambientTimer = 0;

    const v: View = {
      renderer,
      labels,
      scene,
      camera,
      target,
      size,
      buildings,
      workers,
      paths,
      atmosphere,
      clouds,
      reducedMotion: motionQuery.matches,
      wake() {
        if (frame) return;
        window.clearTimeout(ambientTimer);
        ambientTimer = 0;
        frame = requestAnimationFrame(step);
      },
    };
    // Ambient motion: crane jibs, chimney smoke, clouds and path pulse.
    function animate(now: number) {
      buildings.group.traverse((o) => {
        if (o.userData.kind === 'jib') o.rotation.y = jibAngle(now, String(o.userData.seed));
      });
      v.ground?.traverse((o) => {
        if (o.userData.kind !== 'smoke') return;
        const t = ((now / 2600 + o.userData.index / 3) % 1 + 1) % 1;
        o.position.y = o.userData.baseY + t * 0.9;
        ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.75 * (1 - t);
      });
      clouds?.children.forEach((c) => {
        c.position.x = c.userData.baseX + ((now * c.userData.speed) % 40) - 20;
      });
      paths.tick(now, v.reducedMotion);
    }
    function step() {
      frame = 0;
      const now = Date.now();
      const rising = buildings.tick(now, v.reducedMotion);
      const walking = workers.tick(now, v.reducedMotion);
      const ambient = !v.reducedMotion && ambientActive(latest.current.session, walking, now);
      if (ambient) animate(now);
      atmosphere.render(camera);
      labels.render(scene, camera);
      if (rising || walking) frame = requestAnimationFrame(step);
      else if (ambient) ambientTimer = window.setTimeout(() => v.wake(), 1000 / AMBIENT_FPS);
    }
    view.current = v;

    const onMotionChange = () => {
      v.reducedMotion = motionQuery.matches;
      v.wake();
    };
    motionQuery.addEventListener('change', onMotionChange);
    const timers = window.setInterval(() => {
      if (hasTimers(latest.current.session)) v.wake();
    }, 1000);

    const resize = new ResizeObserver(() => {
      v.size = { width: el.clientWidth || 1, height: el.clientHeight || 1 };
      renderer.setSize(v.size.width, v.size.height);
      labels.setSize(v.size.width, v.size.height);
      atmosphere.resize(v.size.width, v.size.height);
      resizeCamera(camera, v.size);
      v.wake();
    });
    resize.observe(el);

    // Drag pans; a click (little movement) selects what is under the pointer.
    let drag: { x: number; y: number; startX: number; startY: number } | undefined;
    const onDown = (e: PointerEvent) => {
      // Tags are buttons: no drag or capture, so their own click fires.
      if ((e.target as HTMLElement).closest('.zoom, .agent-tag')) return;
      drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const scale = BASE_PX * camera.zoom;
      const dx = (e.clientX - drag.x) / scale;
      const dy = (e.clientY - drag.y) / scale;
      drag.x = e.clientX;
      drag.y = e.clientY;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const forward = new THREE.Vector3(-right.z, 0, right.x); // ground direction toward the camera (down-screen)
      target.addScaledVector(right, -dx).addScaledVector(forward, -dy / Math.sin(ISO.elevation));
      aimCamera(camera, target);
      v.wake();
    };
    const onUp = (e: PointerEvent) => {
      if (!drag) return;
      const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      drag = undefined;
      el.classList.remove('dragging');
      if (moved < CLICK_SLOP_PX) latest.current.onSelectAgent(pickAt(v, e, el));
    };
    const onCancel = () => {
      drag = undefined;
      el.classList.remove('dragging');
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.zoom = clampZoom(camera.zoom * Math.exp(-e.deltaY * 0.0015));
      camera.updateProjectionMatrix();
      setZoom(camera.zoom);
      v.wake();
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(ambientTimer);
      window.clearInterval(timers);
      motionQuery.removeEventListener('change', onMotionChange);
      resize.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('wheel', onWheel);
      if (v.ground) disposeTown(v.ground);
      buildings.dispose();
      workers.dispose();
      paths.dispose();
      if (clouds) disposeTown(clouds);
      atmosphere.dispose();
      releaseRenderer(renderer);
      renderer.domElement.remove();
      labels.domElement.remove();
      view.current = undefined;
    };
  }, []);

  const fit = () => {
    const v = view.current;
    if (!v?.layout) return;
    // Fit the plate, which reaches one road width beyond the lots.
    const b = v.layout.bounds;
    const plate = { minX: b.minX - ROAD, maxX: b.maxX + ROAD, minZ: b.minZ - ROAD, maxZ: b.maxZ + ROAD };
    v.camera.zoom = clampZoom(fitZoom(plate, v.size));
    v.camera.updateProjectionMatrix();
    v.target.copy(fitTarget(plate));
    aimCamera(v.camera, v.target);
    setZoom(v.camera.zoom);
    v.wake();
  };

  // A newly shown town opens at DEFAULT_ZOOM, centred; the fit button still shows the whole town.
  const open = (bounds: TownLayout['bounds']) => {
    const v = view.current;
    if (!v) return;
    const b = bounds;
    const start = initialView({ minX: b.minX - ROAD, maxX: b.maxX + ROAD, minZ: b.minZ - ROAD, maxZ: b.maxZ + ROAD });
    v.camera.zoom = clampZoom(start.zoom);
    v.camera.updateProjectionMatrix();
    v.target.copy(start.target);
    aimCamera(v.camera, v.target);
    setZoom(v.camera.zoom);
  };

  // Every session update: rebuild the ground only if its blocks changed; sync the layers.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const layout = layoutTown(session.buildings.map((b) => ({ id: b.agentId, district: b.district })));
    v.layout = layout;
    const key = `${session.id}|${groundKey(layout)}`;
    if (key !== v.groundKey) {
      if (v.ground) {
        v.scene.remove(v.ground);
        disposeTown(v.ground);
      }
      v.ground = buildGround(session, layout, mood);
      v.groundKey = key;
      v.scene.add(v.ground);
      v.atmosphere.fit(layout.bounds);
    } else if (v.ground) {
      updateNoteCounts(v.ground, session, layout);
    }
    v.buildings.sync(session, layout, Date.now());
    v.workers.sync(session, layout);
    v.paths.sync(session, layout);

    // Fit when a session is first shown, and again when its first building appears.
    const fitKey = `${session.id}:${session.buildings.length > 0}`;
    if (fittedFor.current !== fitKey) {
      fittedFor.current = fitKey;
      open(layout.bounds);
    }
    v.wake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.workers.setSelected(selectedAgentId);
    v.wake();
  }, [selectedAgentId, session]);

  const zoomBy = (factor: number) => {
    const v = view.current;
    if (!v) return;
    v.camera.zoom = clampZoom(v.camera.zoom * factor);
    v.camera.updateProjectionMatrix();
    setZoom(v.camera.zoom);
    v.wake();
  };

  return (
    <div className="town" ref={host}>
      <div className="pill zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
          –
        </button>
        <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={fit} aria-label="Fit the town to the window" title="Fit the town to the window">
          ⤢
        </button>
      </div>
    </div>
  );
}

/** The agent under the pointer: a worker's robot, a building, or the hut (the foreman). */
function pickAt(v: View, e: PointerEvent, el: HTMLElement): string | null {
  const rect = el.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, v.camera);
  const roots = [v.workers.group, v.buildings.group, ...(v.ground ? [v.ground] : [])];
  for (const hit of ray.intersectObjects(roots, true)) {
    if (!isShown(hit.object)) continue; // the raycaster ignores visibility
    const id = v.workers.pick(hit.object) ?? v.buildings.pick(hit.object);
    if (id) return id;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      if (o.userData.kind === 'hut') return o.userData.agentId as string;
    }
    if (hit.object.userData.kind === 'plate' || hit.object.userData.kind === 'pad') return null;
  }
  return null;
}
