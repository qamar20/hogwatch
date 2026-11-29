// Colours and building proportions. District colours are natural tones per mood (no purple);
// proportions are derived from the agent id, so an agent always gets the same building.
import type { Mood } from '../state/mood';

export interface DistrictColors {
  pad: string;
  wall: string;
  roof: string;
  /** The signpost's colour bar. */
  note: string;
}

const set = (pad: string, wall: string, roof: string): DistrictColors => ({ pad, wall, roof, note: roof });

/** Morning shift: slate, teal, brick, ochre, moss, steel. */
export const PALETTE: DistrictColors[] = [
  set('#bcd59a', '#f4efe6', '#4f74b3'),
  set('#a9d3b0', '#eef2ea', '#2a9d8f'),
  set('#d8cfa6', '#f3ece2', '#b5523b'),
  set('#d9d49a', '#f5efdf', '#c99a2e'),
  set('#b7cf8f', '#eef0e2', '#5f7f3a'),
  set('#c3cfd6', '#eef1f3', '#5b6b7c'),
];

/** Night shift: the same families, darker grounds and walls, brighter roofs. */
export const NIGHT_PALETTE: DistrictColors[] = [
  set('#2c3d52', '#56667a', '#5f87c4'),
  set('#26423f', '#526f6c', '#33a596'),
  set('#3d3230', '#6b5a55', '#c0644c'),
  set('#3b3a2a', '#6e6a52', '#d4a73f'),
  set('#2c3a28', '#5a6a50', '#7a9a4f'),
  set('#2a333d', '#5d6875', '#8293a6'),
];

export const COLORS = {
  background: '#F6F5F2',
  dots: '#D6D4CF',
  plateTop: '#ECEBE8',
  plateSide: '#D9D7D2',
  window: '#4A4F6A',
  failed: '#E5484D',
  crane: '#F2B632',
  treeA: '#5FC9B0',
  treeB: '#4CC38A',
  trunk: '#9C7B5B',
  hut: '#8E8AF0',
} as const;

export const FLOOR_HEIGHT = 1.1;

export function districtColors(index: number, mood: Mood = 'day'): DistrictColors {
  const palette = mood === 'night' ? NIGHT_PALETTE : PALETTE;
  return palette[((index % palette.length) + palette.length) % palette.length];
}

/** Deterministic PRNG: FNV-1a hash of the seed into mulberry32. */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BuildingSpec {
  width: number;
  depth: number;
  floors: number;
  roofHeight: number;
  chimney: boolean;
  windowsPerRow: number;
}

export function buildingSpec(agentId: string): BuildingSpec {
  const r = seededRandom(agentId);
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  return {
    width: between(1.8, 2.5),
    depth: between(1.8, 2.5),
    floors: 1 + Math.floor(r() * 3),
    roofHeight: between(0.7, 1.1),
    chimney: r() < 0.7,
    windowsPerRow: r() < 0.5 ? 2 : 3,
  };
}

const LABEL_MAX = 24;

export function districtLabel(name: string, built: number, total: number): { title: string; count: string } {
  const base = name || 'agents';
  const title = base.length > LABEL_MAX ? `${base.slice(0, LABEL_MAX)}…` : base;
  return { title, count: `${built}/${total} built` };
}
