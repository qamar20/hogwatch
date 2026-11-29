// Roads, lamps and dispatch routes, as pure geometry over the layout. Roads run along the
// centre lines of the gaps around every claimed block (the hut's included).
import { BLOCK_PITCH, blockCentre, type BlockPos, type TownLayout } from './layout';
import { HUT_DOOR, standPoint } from './motion';

export interface Segment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}
type Point = { x: number; z: number };

/** Distance from a block's centre to the road centre line around it. */
export const EDGE = BLOCK_PITCH / 2;

const claimed = (layout: TownLayout): BlockPos[] => [{ bx: 0, bz: 0 }, ...layout.districts.flatMap((d) => d.blocks)];
const round = (v: number) => Math.round(v * 1000) / 1000;

export function roadSegments(layout: TownLayout): Segment[] {
  const seen = new Map<string, Segment>();
  for (const b of claimed(layout)) {
    const c = blockCentre(b);
    const x0 = round(c.x - EDGE), x1 = round(c.x + EDGE), z0 = round(c.z - EDGE), z1 = round(c.z + EDGE);
    for (const s of [
      { x1: x0, z1: z0, x2: x1, z2: z0 },
      { x1: x0, z1: z1, x2: x1, z2: z1 },
      { x1: x0, z1: z0, x2: x0, z2: z1 },
      { x1: x1, z1: z0, x2: x1, z2: z1 },
    ]) {
      seen.set([s.x1, s.z1, s.x2, s.z2].join(','), s);
    }
  }
  return [...seen.values()];
}

export function lampSpots(layout: TownLayout): Point[] {
  const seen = new Map<string, Point>();
  for (const b of claimed(layout)) {
    const c = blockCentre(b);
    for (const dx of [-EDGE, EDGE]) {
      for (const dz of [-EDGE, EDGE]) {
        const p = { x: round(c.x + dx), z: round(c.z + dz) };
        seen.set(`${p.x},${p.z}`, p);
      }
    }
  }
  return [...seen.values()];
}

const keyOf = (p: Point) => `${round(p.x)},${round(p.z)}`;

/** Shortest path between two road corners over the road network (Dijkstra on block corners). */
function shortest(layout: TownLayout, from: Point[], to: Point[]): Point[] {
  const nodes = new Map<string, Point>();
  const edges = new Map<string, { key: string; w: number }[]>();
  const link = (a: Point, b: Point) => {
    const ka = keyOf(a), kb = keyOf(b), w = Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
    nodes.set(ka, a);
    nodes.set(kb, b);
    edges.set(ka, [...(edges.get(ka) ?? []), { key: kb, w }]);
    edges.set(kb, [...(edges.get(kb) ?? []), { key: ka, w }]);
  };
  for (const r of roadSegments(layout)) link({ x: r.x1, z: r.z1 }, { x: r.x2, z: r.z2 });
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const open = new Set<string>();
  for (const p of from) {
    const k = keyOf(p);
    if (!nodes.has(k)) continue;
    dist.set(k, 0);
    open.add(k);
  }
  const targets = new Set(to.map(keyOf));
  while (open.size) {
    let best = '';
    for (const k of open) if (!best || dist.get(k)! < dist.get(best)!) best = k;
    open.delete(best);
    if (targets.has(best)) {
      const path: Point[] = [];
      for (let k: string | undefined = best; k; k = prev.get(k)) path.unshift(nodes.get(k)!);
      return path;
    }
    for (const { key, w } of edges.get(best) ?? []) {
      const d = dist.get(best)! + w;
      if (d < (dist.get(key) ?? Infinity)) {
        dist.set(key, d);
        prev.set(key, best);
        open.add(key);
      }
    }
  }
  return [];
}

/**
 * Hut door → the hut's front road → the shortest way along the roads → the road east of the
 * lot's block → the lot's stand point. Every leg runs along x or z.
 */
export function dispatchRoute(layout: TownLayout, lotId: string): Point[] {
  const lot = layout.buildings.find((b) => b.id === lotId);
  if (!lot) return [];
  const stand = standPoint(lot);
  const block = { x: Math.round(lot.x / BLOCK_PITCH) * BLOCK_PITCH, z: Math.round(lot.z / BLOCK_PITCH) * BLOCK_PITCH };
  const hutRoad = { x: HUT_DOOR.x, z: round(layout.hut.z + EDGE) };
  const lotRoad = { x: round(block.x + EDGE), z: stand.z };
  const start = [
    { x: round(layout.hut.x - EDGE), z: hutRoad.z },
    { x: round(layout.hut.x + EDGE), z: hutRoad.z },
  ];
  const end = [
    { x: lotRoad.x, z: round(block.z - EDGE) },
    { x: lotRoad.x, z: round(block.z + EDGE) },
  ];
  // Try both ends of both roads and keep the shortest whole route.
  let best: Point[] = [];
  let bestLength = Infinity;
  for (const s of start) {
    for (const e of end) {
      const middle = shortest(layout, [s], [e]);
      if (!middle.length) continue;
      const route = [{ ...HUT_DOOR }, hutRoad, ...middle, lotRoad, stand];
      const length = route.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - route[i].x) + Math.abs(p.z - route[i].z), 0);
      if (length < bestLength) {
        best = route;
        bestLength = length;
      }
    }
  }
  return simplify(best);
}

/** Drops repeated points and points in the middle of a straight run. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && last.x === p.x && last.z === p.z) continue;
    const before = out.at(-2);
    if (last && before && ((before.x === last.x && last.x === p.x) || (before.z === last.z && last.z === p.z))) out.pop();
    out.push(p);
  }
  return out;
}
