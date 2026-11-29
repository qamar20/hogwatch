// The town's building blocks: buildings, scaffolds, the foreman's HQ and robot, trees, bushes,
// lamps and district signposts. No renderer here: everything is plain Object3D, so it can be
// tested without WebGL.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Mood } from '../state/mood';
import { BLOCK_LOTS, LOT } from './layout';
import { MOODS } from './moods';
import { buildingSpec, FLOOR_HEIGHT, seededRandom } from './style';

export type BuildingState = 'scaffold' | 'built' | 'failed';
export const BLOCK_SIZE = BLOCK_LOTS * LOT;
export const PAD_TOP = 0.05;
const PLINTH = 0.22;

/** One material per colour (and transparency) within a single build, plus emissive glows. */
export function materials(mood: Mood = 'day') {
  const cache = new Map<string, THREE.Material>();
  const paint = (color: string, opacity = 1): THREE.MeshStandardMaterial => {
    const key = `${color}/${opacity}`;
    let m = cache.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.02, transparent: opacity < 1, opacity });
      cache.set(key, m);
    }
    return m;
  };
  /** A self-lit material: colour plus emissive at `intensity` (0 = not lit). */
  paint.glow = (color: string, intensity: number): THREE.MeshStandardMaterial => {
    const key = `glow:${color}/${intensity}`;
    let m = cache.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
      cache.set(key, m);
    }
    return m;
  };
  paint.mood = mood;
  /** Frees every material this cache made. */
  paint.dispose = () => {
    for (const m of cache.values()) m.dispose();
    cache.clear();
  };
  return paint;
}
export type Paint = ReturnType<typeof materials>;

export function tagged<T extends THREE.Object3D>(object: T, kind: string, extra: Record<string, unknown> = {}): T {
  object.userData = { kind, ...extra };
  return object;
}

/** A shadow-casting mesh. */
function solid(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function box(paint: Paint, color: string, w: number, h: number, d: number, opacity = 1): THREE.Mesh {
  return solid(new THREE.BoxGeometry(w, h, d), paint(color, opacity));
}

function rounded(paint: Paint, color: string, w: number, h: number, d: number, radius = 0.08): THREE.Mesh {
  return solid(new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2)), paint(color));
}

const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => {
  o.position.set(x, y, z);
  return o;
};

export function gableRoof(paint: Paint, color: string, width: number, depth: number, height: number): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2 - 0.12, 0);
  shape.lineTo(width / 2 + 0.12, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: depth + 0.2, bevelEnabled: false });
  geometry.translate(0, 0, -(depth + 0.2) / 2);
  return tagged(solid(geometry, paint(color)), 'roof');
}

function windowsOn(
  g: THREE.Group,
  paint: Paint,
  spec: { width: number; depth: number; windowsPerRow: number },
  floors: number,
  litShare: number,
  seed: string,
): void {
  const mood = MOODS[paint.mood];
  const r = seededRandom(seed);
  const lit = () => litShare > 0 && r() < litShare;
  for (let floor = 0; floor < floors; floor++) {
    const y = PLINTH + floor * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.55;
    for (let i = 0; i < spec.windowsPerRow; i++) {
      const t = (i + 1) / (spec.windowsPerRow + 1) - 0.5;
      const front = tagged(
        new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.05), lit() ? paint.glow(mood.windowOn, mood.windowGlow) : paint(mood.windowOff)),
        'window',
      );
      front.position.set(t * spec.width, y, spec.depth / 2 + 0.02);
      const side = tagged(
        new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.3), lit() ? paint.glow(mood.windowOn, mood.windowGlow) : paint(mood.windowOff)),
        'window',
      );
      side.position.set(spec.width / 2 + 0.02, y, t * spec.depth);
      g.add(front, side);
    }
  }
}

function crane(paint: Paint, height: number, seed: string): THREE.Group {
  const mood = MOODS[paint.mood];
  const g = tagged(new THREE.Group(), 'crane');
  const mastH = height + 1.6;
  g.add(at(box(paint, mood.crane, 0.16, mastH, 0.16), 0, mastH / 2, 0));
  for (let y = 0.5; y < mastH; y += 0.55) g.add(at(box(paint, mood.craneDark, 0.2, 0.04, 0.2), 0, y, 0));
  const jib = tagged(new THREE.Group(), 'jib', { seed });
  jib.position.y = mastH;
  jib.add(at(box(paint, mood.crane, 2.8, 0.12, 0.12), 1.0, 0, 0));
  jib.add(at(box(paint, mood.craneDark, 0.45, 0.3, 0.28), -0.5, -0.05, 0));
  jib.add(at(box(paint, mood.craneDark, 0.28, 0.24, 0.24), 0.05, 0.2, 0));
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.2, 4), paint(mood.craneDark));
  jib.add(at(cable, 2.0, -0.6, 0));
  jib.add(at(box(paint, mood.plank, 0.4, 0.22, 0.4), 2.0, -1.3, 0));
  g.add(jib);
  return g;
}

export function building(
  paint: Paint,
  agentId: string,
  state: BuildingState,
  district: string,
  colors: { wall: string; roof: string },
  mood: Mood = paint.mood,
): THREE.Group {
  const m = MOODS[mood];
  const spec = buildingSpec(agentId);
  const height = spec.floors * FLOOR_HEIGHT;
  const g = tagged(new THREE.Group(), 'building', { agentId, state, district });
  g.add(at(rounded(paint, m.plinth, spec.width + 0.45, PLINTH, spec.depth + 0.45, 0.06), 0, PLINTH / 2, 0));

  if (state === 'scaffold') {
    // Ground floor done; the floors still to build are see-through outlines. Not progress.
    g.add(at(rounded(paint, colors.wall, spec.width, FLOOR_HEIGHT, spec.depth), 0, PLINTH + FLOOR_HEIGHT / 2, 0));
    windowsOn(g, paint, spec, 1, 0, agentId);
    for (let floor = 1; floor < spec.floors; floor++) {
      const ghost = tagged(
        new THREE.Mesh(
          new THREE.BoxGeometry(spec.width - 0.05, FLOOR_HEIGHT - 0.05, spec.depth - 0.05),
          new THREE.MeshBasicMaterial({ color: colors.roof, transparent: true, opacity: mood === 'night' ? 0.08 : 0.12, depthWrite: false }),
        ),
        'ghost',
      );
      ghost.position.set(0, PLINTH + (floor + 0.5) * FLOOR_HEIGHT, 0);
      ghost.add(
        new THREE.LineSegments(
          new THREE.EdgesGeometry(ghost.geometry),
          new THREE.LineBasicMaterial({ color: colors.roof, transparent: true, opacity: 0.6 }),
        ),
      );
      g.add(ghost);
    }
    // Poles and plank decks.
    const poleH = height + 0.3;
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [1, 0]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, poleH, 6), paint(m.scaffold));
      pole.castShadow = true;
      g.add(at(pole, x * (spec.width / 2 + 0.15), PLINTH + poleH / 2, z * (spec.depth / 2 + 0.15)));
    }
    for (let floor = 1; floor <= spec.floors; floor++) {
      const y = PLINTH + floor * FLOOR_HEIGHT - 0.04;
      g.add(at(box(paint, m.plank, spec.width + 0.5, 0.05, 0.28), 0, y, spec.depth / 2 + 0.2));
      g.add(at(box(paint, m.plank, 0.28, 0.05, spec.depth + 0.5), spec.width / 2 + 0.2, y, 0));
    }
    g.add(at(crane(paint, height, agentId), -(spec.width / 2 + 0.55), 0, -(spec.depth / 2 + 0.35)));
    // Site clutter.
    const cone = () => solid(new THREE.ConeGeometry(0.12, 0.3, 10), paint(m.cone));
    g.add(at(cone(), spec.width / 2 + 0.5, 0.15, spec.depth / 2 + 0.55));
    g.add(at(cone(), spec.width / 2 + 0.85, 0.15, spec.depth / 2 + 0.2));
    g.add(at(rounded(paint, m.plank, 0.45, 0.35, 0.45, 0.04), -0.7, 0.18, spec.depth / 2 + 0.55));
    return g;
  }

  const failed = state === 'failed';
  const wall = failed ? m.failed : colors.wall;
  const roofColor = failed ? m.failed : colors.roof;
  g.add(at(rounded(paint, wall, spec.width, height, spec.depth), 0, PLINTH + height / 2, 0));
  for (let floor = 1; floor < spec.floors; floor++) {
    g.add(at(box(paint, m.plinth, spec.width + 0.06, 0.06, spec.depth + 0.06), 0, PLINTH + floor * FLOOR_HEIGHT, 0));
  }
  windowsOn(g, paint, spec, spec.floors, failed ? 0 : m.windowsLit, agentId);
  // Door and awning on the front.
  g.add(at(box(paint, m.hqDoor, 0.42, 0.62, 0.05), -spec.width / 4, PLINTH + 0.31, spec.depth / 2 + 0.03));
  g.add(at(box(paint, roofColor, 0.66, 0.05, 0.3), -spec.width / 4, PLINTH + 0.68, spec.depth / 2 + 0.14));
  const roof = gableRoof(paint, roofColor, spec.width, spec.depth, spec.roofHeight);
  roof.position.y = PLINTH + height;
  g.add(roof);
  if (spec.chimney) g.add(at(box(paint, m.plinth, 0.25, 0.7, 0.25), spec.width / 4, PLINTH + height + spec.roofHeight * 0.6, -spec.depth / 4));
  if (spec.floors >= 3) g.add(at(rounded(paint, m.metal, 0.5, 0.3, 0.4, 0.06), -spec.width / 4, PLINTH + height + 0.12, spec.depth / 4));
  // Planter by the door.
  g.add(at(rounded(paint, m.plinth, 0.5, 0.25, 0.3, 0.06), spec.width / 4, 0.12, spec.depth / 2 + 0.32));
  g.add(at(solid(new THREE.SphereGeometry(0.22, 12, 10), paint(m.leaf)), spec.width / 4, 0.36, spec.depth / 2 + 0.32));
  return g;
}

/** The foreman's headquarters: tagged 'hut' (with the foreman's id) so picking works as before. */
export function hq(paint: Paint, foremanId: string): THREE.Group {
  const m = MOODS[paint.mood];
  const g = tagged(new THREE.Group(), 'hut', { agentId: foremanId });
  const body = new THREE.Group();
  body.position.set(-0.6, 0, -0.6);
  g.add(body);
  body.add(at(rounded(paint, m.plinth, 5.0, 0.4, 3.8, 0.1), 0, 0.2, 0));
  for (let i = 0; i < 3; i++) body.add(at(box(paint, m.plinth, 1.6, 0.14, 0.32), 0, 0.07 + i * 0.13, 2.25 - i * 0.28));
  body.add(at(rounded(paint, m.hqWall, 4.0, 2.6, 2.8, 0.1), 0, 1.7, -0.1));
  body.add(at(box(paint, m.hqTrim, 4.08, 0.12, 2.88), 0, 1.55, -0.1));
  const roof = gableRoof(paint, m.hqRoof, 2.8, 4.0, 1.4);
  roof.position.y = 3.0;
  roof.rotation.y = Math.PI / 2;
  roof.position.z = -0.1;
  body.add(roof);
  body.add(at(box(paint, m.hqDoor, 1.0, 1.15, 0.08), 0, 0.98, 1.31));
  const lit = paint.mood === 'night';
  const pane = () => new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.06), lit ? paint.glow(m.windowOn, m.windowGlow) : paint(m.windowOff));
  for (const [x, y] of [[-1.35, 1.05], [1.35, 1.05], [-1.35, 2.25], [0, 2.25], [1.35, 2.25]]) body.add(at(tagged(pane(), 'window'), x, y, 1.31));
  body.add(at(tagged(rounded(paint, m.foreman, 1.9, 0.42, 0.1, 0.04), 'signboard'), 0, 1.85, 1.38));
  body.add(at(box(paint, m.metal, 0.08, 3.2, 0.08), -2.15, 1.8, 1.2));
  const flag = tagged(box(paint, m.foreman, 0.75, 0.45, 0.03), 'flag');
  flag.rotation.y = 0.25;
  body.add(at(flag, -1.75, 3.15, 1.2));
  body.add(at(box(paint, m.plinth, 0.4, 1.0, 0.4), 1.3, 3.9, -0.7));
  for (let i = 0; i < 3; i++) {
    const puff = tagged(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.24 + i * 0.1, 12, 10),
        new THREE.MeshStandardMaterial({ color: m.smoke, transparent: true, opacity: 0.75 - i * 0.2, roughness: 1 }),
      ),
      'smoke',
      { index: i, baseY: 4.6 + i * 0.5 },
    );
    body.add(at(puff, 1.3 + i * 0.28, 4.6 + i * 0.5, -0.7 - i * 0.2));
  }
  body.add(at(rounded(paint, m.plank, 1.1, 0.12, 0.35, 0.04), 2.0, 0.55, 1.6));
  return g;
}

/** The foreman: a bigger robot in a white helmet and hi-vis vest, holding a clipboard. */
export function foremanRobot(paint: Paint): THREE.Group {
  const m = MOODS[paint.mood];
  const g = tagged(new THREE.Group(), 'foremanRobot');
  const s = new THREE.Group();
  s.scale.setScalar(1.8);
  g.add(s);
  s.add(at(rounded(paint, m.robotBody, 0.5, 0.48, 0.38, 0.12), 0, 0.46, 0));
  s.add(at(rounded(paint, m.vest, 0.54, 0.34, 0.42, 0.1), 0, 0.5, 0));
  for (const y of [0.44, 0.58]) s.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.44), paint.glow(m.reflect, m.reflectGlow)), 0, y, 0));
  for (const x of [-0.13, 0.13]) s.add(at(solid(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 8), paint(m.robotDark)), x, 0.11, 0));
  s.add(at(rounded(paint, m.robotBody, 0.46, 0.34, 0.36, 0.11), 0, 0.9, 0));
  s.add(at(tagged(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.05), paint.glow(m.visor, 1.2)), 'visor'), 0, 0.92, 0.18));
  const helmet = tagged(new THREE.Group(), 'helmet');
  helmet.add(at(solid(new THREE.SphereGeometry(0.26, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint('#ffffff')), 0, 1.06, 0));
  helmet.add(at(solid(new THREE.CylinderGeometry(0.33, 0.33, 0.035, 18), paint('#ffffff')), 0, 1.07, 0.03));
  helmet.add(at(box(paint, m.foreman, 0.06, 0.05, 0.5), 0, 1.3, 0));
  s.add(helmet);
  const holding = at(rounded(paint, m.robotDark, 0.1, 0.32, 0.1, 0.04), -0.32, 0.5, 0.06);
  holding.rotation.x = -0.9;
  const board = at(rounded(paint, m.plank, 0.26, 0.34, 0.03, 0.01), -0.32, 0.62, 0.28);
  board.rotation.x = -0.5;
  const pointing = at(rounded(paint, m.robotDark, 0.1, 0.34, 0.1, 0.04), 0.33, 0.66, 0.05);
  pointing.rotation.z = -1.1;
  s.add(holding, board, pointing);
  return g;
}

export function tree(paint: Paint, color: string, pine = false): THREE.Group {
  const m = MOODS[paint.mood];
  const g = tagged(new THREE.Group(), 'tree');
  g.add(at(solid(new THREE.CylinderGeometry(0.1, 0.13, 0.7, 6), paint(m.trunk)), 0, 0.35, 0));
  if (pine) {
    g.add(at(solid(new THREE.ConeGeometry(0.6, 1.0, 7), paint(m.leafDark)), 0, 1.0, 0));
    g.add(at(solid(new THREE.ConeGeometry(0.45, 0.8, 7), paint(color)), 0, 1.5, 0));
  } else {
    g.add(at(solid(new THREE.IcosahedronGeometry(0.58, 1), paint(color)), 0, 1.1, 0));
    g.add(at(solid(new THREE.IcosahedronGeometry(0.36, 1), paint(m.leafDark)), 0.32, 0.85, 0.18));
  }
  return g;
}

export function bush(paint: Paint): THREE.Mesh {
  const b = tagged(solid(new THREE.SphereGeometry(0.38, 12, 8), paint(MOODS[paint.mood].leaf)), 'bush');
  b.scale.y = 0.7;
  return b;
}

let disc: THREE.Texture | null | undefined;
/** A white radial falloff, shared by every lamp's ground glow (null where there is no canvas). */
function softDisc(): THREE.Texture | null {
  if (disc !== undefined) return disc;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  if (!g) return (disc = null);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return (disc = new THREE.CanvasTexture(canvas));
}

/** A street lamp: post and bulb; at night the bulb glows and a soft disc lights the ground. */
export function lamp(paint: Paint): THREE.Group {
  const m = MOODS[paint.mood];
  const g = tagged(new THREE.Group(), 'lamp');
  g.add(at(solid(new THREE.CylinderGeometry(0.04, 0.06, 1.7, 6), paint(m.metal)), 0, 0.85, 0));
  const night = m.bulbGlow > 0;
  g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), night ? paint.glow(m.lampOn, m.bulbGlow) : paint(m.lampOff)), 0, 1.75, 0));
  if (m.lampDisc > 0) {
    const disc = tagged(
      new THREE.Mesh(
        new THREE.CircleGeometry(1.3, 32),
        new THREE.MeshBasicMaterial({
          color: m.lampOn,
          map: softDisc(),
          transparent: true,
          opacity: m.lampDisc,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
      'glowDisc',
    );
    disc.rotation.x = -Math.PI / 2;
    g.add(at(disc, 0, 0.03, 0));
  }
  return g;
}

/** A district signpost: post and board in the district colour; the label sits above it. */
export function signpost(paint: Paint, color: string): THREE.Group {
  const g = tagged(new THREE.Group(), 'signpost');
  g.add(at(solid(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), paint(MOODS[paint.mood].metal)), 0, 0.6, 0));
  g.add(at(rounded(paint, color, 0.9, 0.5, 0.08, 0.04), 0, 1.2, 0));
  return g;
}

export function districtNote(title: string, count: string, color: string, district = ''): CSS2DObject {
  const element = document.createElement('div');
  element.className = 'district-note';
  element.style.setProperty('--d', color);
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = title;
  const c = document.createElement('div');
  c.className = 'count';
  c.textContent = count;
  element.append(t, c);
  return tagged(new CSS2DObject(element), 'districtLabel', { district });
}

export const knownState = (s: unknown): BuildingState => (s === 'built' || s === 'failed' ? s : 'scaffold');

/** Frees every geometry and material under `root`, and removes HTML labels from the page. */
export function disposeTown(root: THREE.Object3D): void {
  const done = new Set<object>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      if (!done.has(o.geometry)) {
        done.add(o.geometry);
        o.geometry.dispose();
      }
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!done.has(mat)) {
          done.add(mat);
          mat.dispose();
        }
      }
    }
    if (o instanceof CSS2DObject) o.element.remove();
  });
}
