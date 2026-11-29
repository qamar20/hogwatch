import { expect, test } from 'vitest';
import { BLOCK_PITCH, blockCentre, layoutTown, LOT } from '../src/town/layout';

const many = (district: string, n: number, prefix = district) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, district }));
const ONE_BIG = many('big', 100);
const TEN_SMALL = [0, 1].flatMap((round) => Array.from({ length: 10 }, (_, d) => ({ id: `d${d}-${round}`, district: `d${d}` })));

test('an empty town is just the hut block', () => {
  const t = layoutTown([]);
  expect(t.districts).toEqual([]);
  expect(t.buildings).toEqual([]);
  expect(t.hut).toEqual({ x: 0, z: 0 });
  expect(t.bounds).toEqual({ minX: -4.5, maxX: 4.5, minZ: -4.5, maxZ: 4.5 });
});

test('the first district takes the first spiral block', () => {
  const t = layoutTown([{ id: 'a', district: 'Explore' }]);
  expect(t.districts).toHaveLength(1);
  expect(t.districts[0]).toMatchObject({ name: 'Explore', index: 0, blocks: [{ bx: -1, bz: -1 }] });
  const c = blockCentre({ bx: -1, bz: -1 });
  expect(c).toEqual({ x: -BLOCK_PITCH, z: -BLOCK_PITCH });
  expect(t.buildings[0]).toEqual({ id: 'a', district: 'Explore', x: c.x - LOT, z: c.z - LOT });
});

test('fills a block row by row', () => {
  const t = layoutTown(many('Explore', 9));
  const c = blockCentre({ bx: -1, bz: -1 });
  expect(t.districts[0].blocks).toHaveLength(1);
  expect(t.buildings.map((b) => [b.x - c.x, b.z - c.z])).toEqual([
    [-3, -3], [0, -3], [3, -3],
    [-3, 0], [0, 0], [3, 0],
    [-3, 3], [0, 3], [3, 3],
  ]);
});

test('a tenth building claims the nearest free block', () => {
  const t = layoutTown(many('Explore', 10));
  const [first, second] = t.districts[0].blocks;
  expect(Math.hypot(second.bx - first.bx, second.bz - first.bz)).toBe(1);
  const c = blockCentre(second);
  expect(t.buildings[9]).toMatchObject({ x: c.x - LOT, z: c.z - LOT });
});

test('a second district takes the next spiral block', () => {
  const t = layoutTown([{ id: 'a', district: 'Explore' }, { id: 'b', district: 'Plan' }]);
  expect(t.districts.map((d) => [d.name, d.index, d.blocks])).toEqual([
    ['Explore', 0, [{ bx: -1, bz: -1 }]],
    ['Plan', 1, [{ bx: 0, bz: -1 }]],
  ]);
});

test('is deterministic', () => {
  expect(layoutTown(ONE_BIG)).toEqual(layoutTown(structuredClone(ONE_BIG)));
  expect(layoutTown(TEN_SMALL)).toEqual(layoutTown(structuredClone(TEN_SMALL)));
});

test.each([
  ['one district of 100', ONE_BIG],
  ['ten districts of 2', TEN_SMALL],
])('is append-only: adding buildings never moves earlier ones (%s)', (_, input) => {
  const full = layoutTown(input);
  for (let n = 1; n <= input.length; n++) {
    const prefix = layoutTown(input.slice(0, n));
    expect(prefix.buildings).toEqual(full.buildings.slice(0, n));
    for (const d of prefix.districts) {
      const later = full.districts.find((x) => x.name === d.name)!;
      expect(later.index).toBe(d.index);
      expect(later.blocks.slice(0, d.blocks.length)).toEqual(d.blocks);
    }
  }
});

test.each([
  ['one district of 100', ONE_BIG],
  ['ten districts of 2', TEN_SMALL],
])('never puts two buildings on one lot or a block in two districts (%s)', (_, input) => {
  const t = layoutTown(input);
  const lots = t.buildings.map((b) => `${b.x},${b.z}`);
  expect(new Set(lots).size).toBe(lots.length);
  const blocks = t.districts.flatMap((d) => d.blocks.map((b) => `${b.bx},${b.bz}`));
  expect(new Set(blocks).size).toBe(blocks.length);
  expect(blocks).not.toContain('0,0');
});

test('stays compact at both extremes', () => {
  const big = layoutTown(ONE_BIG);
  expect(big.districts[0].blocks).toHaveLength(12);
  expect(big.bounds.maxX - big.bounds.minX).toBeLessThanOrEqual(6 * BLOCK_PITCH);
  expect(big.bounds.maxZ - big.bounds.minZ).toBeLessThanOrEqual(6 * BLOCK_PITCH);

  const small = layoutTown(TEN_SMALL);
  expect(small.districts).toHaveLength(10);
  const blocks = small.districts.flatMap((d) => d.blocks);
  expect(blocks).toHaveLength(10);
  expect(blocks.every((b) => Math.max(Math.abs(b.bx), Math.abs(b.bz)) <= 2)).toBe(true);
});

test('bounds cover every claimed block and the hut', () => {
  const t = layoutTown(ONE_BIG);
  for (const b of t.buildings) {
    expect(b.x).toBeGreaterThan(t.bounds.minX);
    expect(b.x).toBeLessThan(t.bounds.maxX);
    expect(b.z).toBeGreaterThan(t.bounds.minZ);
    expect(b.z).toBeLessThan(t.bounds.maxZ);
  }
  expect(t.bounds.minX).toBeLessThanOrEqual(-4.5);
  expect(t.bounds.maxX).toBeGreaterThanOrEqual(4.5);
});

test('puts the district label at the front corner of its first block', () => {
  const t = layoutTown([{ id: 'a', district: 'Explore' }]);
  const c = blockCentre({ bx: -1, bz: -1 });
  expect(t.districts[0].labelAt).toEqual({ x: c.x + 4.9, z: c.z + 4.9 });
});

test('ignores a repeated building id', () => {
  const t = layoutTown([
    { id: 'a', district: 'Explore' },
    { id: 'a', district: 'Explore' },
    { id: 'b', district: 'Explore' },
  ]);
  expect(t.buildings.map((b) => b.id)).toEqual(['a', 'b']);
});

test('district labels sit in the road, clear of every lot', () => {
  const t = layoutTown(many('Explore', 9));
  const { x, z } = t.districts[0].labelAt;
  for (const b of t.buildings) {
    expect(Math.abs(x - b.x) < LOT / 2 && Math.abs(z - b.z) < LOT / 2).toBe(false);
  }
  const c = blockCentre(t.districts[0].blocks[0]);
  expect(x - c.x).toBeGreaterThan((3 * LOT) / 2);
  expect(z - c.z).toBeGreaterThan((3 * LOT) / 2);
});
