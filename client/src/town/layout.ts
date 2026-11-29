// Deterministic, append-only town layout. Districts own whole blocks of 3×3 lots on a block
// grid around the foreman's hut at block (0,0). Nothing ever moves once placed.

export const LOT = 3;
export const BLOCK_LOTS = 3;
export const ROAD = 1.5;
export const BLOCK_PITCH = BLOCK_LOTS * LOT + ROAD; // 10.5

export interface BlockPos {
  bx: number;
  bz: number;
}
export interface LaidOutDistrict {
  name: string;
  index: number;
  blocks: BlockPos[];
  labelAt: { x: number; z: number };
}
export interface LaidOutBuilding {
  id: string;
  district: string;
  x: number;
  z: number;
}
export interface TownLayout {
  hut: { x: number; z: number };
  districts: LaidOutDistrict[];
  buildings: LaidOutBuilding[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

const LOTS_PER_BLOCK = BLOCK_LOTS * BLOCK_LOTS;
const HALF_BLOCK = (BLOCK_LOTS * LOT) / 2;
const key = (b: BlockPos) => `${b.bx},${b.bz}`;
/** District notes sit in the road just past the pad's front corner, clear of every lot. */
const LABEL_OFFSET = HALF_BLOCK + 0.4;

export function blockCentre(b: BlockPos): { x: number; z: number } {
  return { x: b.bx * BLOCK_PITCH, z: b.bz * BLOCK_PITCH };
}

/** Every block except (0,0), ring by ring, by angle from −π within a ring. */
const spiral: BlockPos[] = [];
let ring = 0;
function spiralUpTo(count: number): BlockPos[] {
  while (spiral.length < count) {
    ring += 1;
    const ringBlocks: BlockPos[] = [];
    for (let bx = -ring; bx <= ring; bx++) {
      for (let bz = -ring; bz <= ring; bz++) {
        if (Math.max(Math.abs(bx), Math.abs(bz)) === ring) ringBlocks.push({ bx, bz });
      }
    }
    ringBlocks.sort((a, b) => Math.atan2(a.bz, a.bx) - Math.atan2(b.bz, b.bx) || a.bx - b.bx || a.bz - b.bz);
    spiral.push(...ringBlocks);
  }
  return spiral;
}

export function layoutTown(buildings: { id: string; district: string }[]): TownLayout {
  const districts: (LaidOutDistrict & { used: number })[] = [];
  const byName = new Map<string, LaidOutDistrict & { used: number }>();
  const taken = new Set<string>([key({ bx: 0, bz: 0 })]);
  const placed: LaidOutBuilding[] = [];
  const seen = new Set<string>();

  const firstFreeInSpiral = (): BlockPos => {
    for (let n = 64; ; n *= 2) {
      const free = spiralUpTo(n).find((b) => !taken.has(key(b)));
      if (free) return free;
    }
  };

  const nearestFreeTo = (origin: BlockPos): BlockPos => {
    // Enough of the spiral to contain every taken block plus a free ring around them.
    const blocks = spiralUpTo(taken.size * 9 + 64);
    let best: BlockPos | undefined;
    let bestDistance = Infinity;
    for (const b of blocks) {
      if (taken.has(key(b))) continue;
      const d = Math.hypot(b.bx - origin.bx, b.bz - origin.bz);
      if (d < bestDistance) {
        best = b;
        bestDistance = d;
      }
    }
    return best!;
  };

  const claim = (b: BlockPos) => {
    taken.add(key(b));
    return { ...b };
  };

  for (const building of buildings) {
    if (seen.has(building.id)) continue;
    seen.add(building.id);

    let district = byName.get(building.district);
    if (!district) {
      const first = claim(firstFreeInSpiral());
      const c = blockCentre(first);
      district = {
        name: building.district,
        index: districts.length,
        blocks: [first],
        labelAt: { x: c.x + LABEL_OFFSET, z: c.z + LABEL_OFFSET },
        used: 0,
      };
      districts.push(district);
      byName.set(building.district, district);
    } else if (district.used === district.blocks.length * LOTS_PER_BLOCK) {
      district.blocks.push(claim(nearestFreeTo(district.blocks[0])));
    }

    const slot = district.used % LOTS_PER_BLOCK;
    const block = blockCentre(district.blocks[district.blocks.length - 1]);
    const lx = slot % BLOCK_LOTS;
    const lz = Math.floor(slot / BLOCK_LOTS);
    placed.push({ id: building.id, district: building.district, x: block.x + (lx - 1) * LOT, z: block.z + (lz - 1) * LOT });
    district.used += 1;
  }

  const allBlocks = [{ bx: 0, bz: 0 }, ...districts.flatMap((d) => d.blocks)];
  const xs = allBlocks.map((b) => blockCentre(b).x);
  const zs = allBlocks.map((b) => blockCentre(b).z);
  return {
    hut: { x: 0, z: 0 },
    districts: districts.map(({ used: _used, ...d }) => d),
    buildings: placed,
    bounds: {
      minX: Math.min(...xs) - HALF_BLOCK,
      maxX: Math.max(...xs) + HALF_BLOCK,
      minZ: Math.min(...zs) - HALF_BLOCK,
      maxZ: Math.max(...zs) + HALF_BLOCK,
    },
  };
}
