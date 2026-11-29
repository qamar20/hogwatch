// The town's ground layer: plate, district pads, roads, lamps, the foreman's HQ, trees, bushes
// and district signposts. Rebuilt only when districts or blocks change; counts update in place.
import * as THREE from 'three';
import type { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { WireSession } from '../../../server/src/types';
import type { Mood } from '../state/mood';
import { blockCentre, ROAD, type TownLayout } from './layout';
import { MOODS } from './moods';
import { BLOCK_SIZE, box, bush, districtNote, hq, lamp, materials, PAD_TOP, signpost, tagged, tree } from './parts';
import { lampSpots, roadSegments } from './streets';
import { districtColors, districtLabel, seededRandom } from './style';

/** Changes only when a district or block is added. */
export function groundKey(layout: TownLayout): string {
  return layout.districts.map((d) => `${d.name}:${d.blocks.map((b) => `${b.bx},${b.bz}`).join(';')}`).join('|');
}

function counts(session: WireSession, layout: TownLayout, district: string) {
  const inDistrict = layout.buildings.filter((b) => b.district === district);
  const built = inDistrict.filter((b) => session.buildings.find((x) => x.agentId === b.id)?.state === 'built').length;
  return districtLabel(district, built, inDistrict.length);
}

export function buildGround(session: WireSession, layout: TownLayout, mood: Mood = 'day'): THREE.Group {
  const m = MOODS[mood];
  const paint = materials(mood);
  const ground = tagged(new THREE.Group(), 'ground', { sessionId: session.id });
  const { bounds } = layout;

  const plateW = bounds.maxX - bounds.minX + 2 * ROAD;
  const plateD = bounds.maxZ - bounds.minZ + 2 * ROAD;
  const side = paint(m.plateSide);
  const top = paint(m.plateTop);
  const plate = tagged(
    new THREE.Mesh(new THREE.BoxGeometry(plateW, 0.6, plateD), [side, side, top, side, side, side]),
    'plate',
  );
  plate.receiveShadow = true;
  plate.position.set((bounds.minX + bounds.maxX) / 2, -0.3, (bounds.minZ + bounds.maxZ) / 2);
  ground.add(plate);

  const foreman = hq(paint, session.foreman?.id ?? `main:${session.id}`);
  foreman.position.set(layout.hut.x, PAD_TOP, layout.hut.z);
  ground.add(foreman);

  // Roads around every claimed block, with lane dashes by day.
  for (const s of roadSegments(layout)) {
    const horizontal = s.z1 === s.z2;
    const length = Math.abs(horizontal ? s.x2 - s.x1 : s.z2 - s.z1) + ROAD;
    const road = tagged(box(paint, m.road, horizontal ? length : ROAD * 0.9, 0.04, horizontal ? ROAD * 0.9 : length), 'road');
    road.castShadow = false;
    road.position.set((s.x1 + s.x2) / 2, 0.02, (s.z1 + s.z2) / 2);
    ground.add(road);
    if (m.roadLine) {
      const span = length - ROAD;
      for (let t = 0.7; t < span; t += 1.4) {
        const dash = box(paint, m.roadLine, horizontal ? 0.6 : 0.08, 0.02, horizontal ? 0.08 : 0.6);
        dash.castShadow = false;
        const x = horizontal ? Math.min(s.x1, s.x2) + t : s.x1;
        const z = horizontal ? s.z1 : Math.min(s.z1, s.z2) + t;
        dash.position.set(x, 0.05, z);
        ground.add(dash);
      }
    }
  }

  const claimed = new Set(['0,0']);
  const signs: { x: number; z: number }[] = [];
  for (const district of layout.districts) {
    const colors = districtColors(district.index, mood);
    for (const b of district.blocks) {
      claimed.add(`${b.bx},${b.bz}`);
      const pad = tagged(box(paint, colors.pad, BLOCK_SIZE, 0.1, BLOCK_SIZE), 'pad', { district: district.name });
      pad.castShadow = false;
      const c = blockCentre(b);
      pad.position.set(c.x, 0, c.z);
      ground.add(pad);
    }
    const post = signpost(paint, colors.note);
    post.position.set(district.labelAt.x, PAD_TOP, district.labelAt.z);
    ground.add(post);
    signs.push(district.labelAt);
    const label = counts(session, layout, district.name);
    const note = districtNote(label.title, label.count, colors.note, district.name);
    note.position.set(district.labelAt.x, 1.9, district.labelAt.z);
    ground.add(note);
  }

  // Lamps on road corners, except where a signpost already stands.
  for (const spot of lampSpots(layout)) {
    if (signs.some((s) => Math.hypot(s.x - spot.x, s.z - spot.z) < 1)) continue;
    const l = lamp(paint);
    l.position.set(spot.x, PAD_TOP, spot.z);
    ground.add(l);
  }

  // Two trees and two bushes on every unclaimed block inside the plate.
  const toBlock = (v: number) => Math.round(v / (BLOCK_SIZE + ROAD));
  for (let bx = toBlock(bounds.minX + BLOCK_SIZE / 2); bx <= toBlock(bounds.maxX - BLOCK_SIZE / 2); bx++) {
    for (let bz = toBlock(bounds.minZ + BLOCK_SIZE / 2); bz <= toBlock(bounds.maxZ - BLOCK_SIZE / 2); bz++) {
      if (claimed.has(`${bx},${bz}`)) continue;
      const r = seededRandom(`${session.id}:${bx},${bz}`);
      const c = blockCentre({ bx, bz });
      for (let i = 0; i < 2; i++) {
        const t = tree(paint, r() < 0.5 ? m.leaf : m.leafDark, r() < 0.4);
        t.position.set(c.x + (r() - 0.5) * 7, PAD_TOP, c.z + (r() - 0.5) * 7);
        t.scale.setScalar(0.9 + r() * 0.35);
        ground.add(t);
      }
      for (let i = 0; i < 2; i++) {
        const b = bush(paint);
        b.position.set(c.x + (r() - 0.5) * 7, 0.2, c.z + (r() - 0.5) * 7);
        ground.add(b);
      }
    }
  }
  return ground;
}

export function updateNoteCounts(ground: THREE.Group, session: WireSession, layout: TownLayout): void {
  ground.traverse((o) => {
    if (o.userData.kind !== 'districtLabel') return;
    const count = (o as CSS2DObject).element.querySelector('.count');
    if (count) count.textContent = counts(session, layout, o.userData.district).count;
  });
}
