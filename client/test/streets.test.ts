import { expect, test } from 'vitest';
import { blockCentre, layoutTown } from '../src/town/layout';
import { HUT_DOOR, standPoint } from '../src/town/motion';
import { dispatchRoute, lampSpots, roadSegments } from '../src/town/streets';

const layout = layoutTown([
  { id: 'a1', district: 'Explore' },
  { id: 'a2', district: 'Explore' },
  { id: 'b1', district: 'general-purpose' },
]);
const blocks = [{ bx: 0, bz: 0 }, ...layout.districts.flatMap((d) => d.blocks)];
const EDGE = 5.25;
const on = (s: { x1: number; z1: number; x2: number; z2: number }, x: number, z: number) =>
  x >= Math.min(s.x1, s.x2) - 1e-9 && x <= Math.max(s.x1, s.x2) + 1e-9 && z >= Math.min(s.z1, s.z2) - 1e-9 && z <= Math.max(s.z1, s.z2) + 1e-9;

test('roads run along every side of every claimed block', () => {
  const roads = roadSegments(layout);
  for (const b of blocks) {
    const c = blockCentre(b);
    for (const [x, z] of [[c.x, c.z - EDGE], [c.x, c.z + EDGE], [c.x - EDGE, c.z], [c.x + EDGE, c.z]]) {
      expect(roads.some((s) => on(s, x, z)), `edge at ${x},${z}`).toBe(true);
    }
  }
  const keys = roads.map((s) => [s.x1, s.z1, s.x2, s.z2].join(','));
  expect(new Set(keys).size).toBe(keys.length);
});

test('lamps sit on road corners without duplicates', () => {
  const lamps = lampSpots(layout);
  const keys = lamps.map((p) => `${p.x},${p.z}`);
  expect(new Set(keys).size).toBe(keys.length);
  for (const p of lamps) expect(Math.abs(Math.abs(p.x % 10.5) - EDGE) < 1e-9 || Math.abs(p.x) === EDGE).toBe(true);
  expect(lamps).toContainEqual({ x: EDGE, z: EDGE });
});

test("a dispatch route starts at the hut, ends at the lot's stand point, and moves only along x or z", () => {
  for (const lot of layout.buildings) {
    const route = dispatchRoute(layout, lot.id);
    expect(route[0]).toEqual(HUT_DOOR);
    expect(route.at(-1)).toEqual(standPoint(lot));
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      expect(a.x === b.x || a.z === b.z).toBe(true);
      expect(a.x === b.x && a.z === b.z).toBe(false);
    }
  }
  expect(dispatchRoute(layout, 'nobody')).toEqual([]);
});

test('a dispatch route between the door and the lot runs from road corner to road corner along real roads', () => {
  // The fixture's layout: three Explore lots and two general-purpose lots.
  const fixtureLayout = layoutTown(
    ['e1', 'e2', 'e3'].map((id) => ({ id, district: 'Explore' })).concat(['g1', 'g2'].map((id) => ({ id, district: 'general-purpose' }))),
  );
  const corners = new Set(lampSpots(fixtureLayout).map((p) => `${p.x},${p.z}`));
  for (const lot of fixtureLayout.buildings) {
    const route = dispatchRoute(fixtureLayout, lot.id);
    // door → hut road → corners… → the lot's road → the lot
    for (const p of route.slice(2, -2)) expect(corners.has(`${p.x},${p.z}`), `${p.x},${p.z} is a corner`).toBe(true);
    // Every leg between two corners runs along a real road.
    const roads = roadSegments(fixtureLayout);
    for (let i = 2; i < route.length - 2; i++) {
      const a = route[i - 1], b = route[i];
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      expect(roads.some((r) => on(r, mid.x, mid.z)), `${a.x},${a.z} → ${b.x},${b.z} is on a road`).toBe(true);
    }
  }
});
