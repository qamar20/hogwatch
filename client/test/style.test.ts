import { expect, test } from 'vitest';
import { buildingSpec, COLORS, districtColors, districtLabel, NIGHT_PALETTE, PALETTE, seededRandom } from '../src/town/style';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const FIXTURE_AGENTS = ['aec566b4610f6fcdc', 'af141e42a8455c540', 'afa9c6041c2351fc9', 'a18bb633717b40d13', 'adf5a4fc007c90b94'];

test('the palette has six natural district colour sets per mood, and cycles', () => {
  expect(PALETTE).toHaveLength(6);
  expect(PALETTE.map((c) => c.roof)).toEqual(['#4f74b3', '#2a9d8f', '#b5523b', '#c99a2e', '#5f7f3a', '#5b6b7c']);
  expect(NIGHT_PALETTE.map((c) => c.roof)).toEqual(['#5f87c4', '#33a596', '#c0644c', '#d4a73f', '#7a9a4f', '#8293a6']);
  expect(PALETTE[0]).toEqual({ pad: '#bcd59a', wall: '#f4efe6', roof: '#4f74b3', note: '#4f74b3' });
  expect(NIGHT_PALETTE[1]).toEqual({ pad: '#26423f', wall: '#526f6c', roof: '#33a596', note: '#33a596' });
  for (const c of [...PALETTE, ...NIGHT_PALETTE]) for (const v of Object.values(c)) expect(v).toMatch(HEX);
  for (const v of Object.values(COLORS)) expect(v).toMatch(HEX);
  expect(districtColors(0)).toBe(districtColors(6));
  expect(districtColors(7)).toBe(PALETTE[1]);
  expect(districtColors(7, 'night')).toBe(NIGHT_PALETTE[1]);
});

function hsl(hex: string): { h: number; s: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s };
}

test('no district colour is purple', () => {
  for (const c of [...PALETTE, ...NIGHT_PALETTE]) {
    for (const v of Object.values(c)) {
      const { h, s } = hsl(v);
      expect(h >= 250 && h <= 300 && s > 0.25, `${v} is purple`).toBe(false);
    }
  }
});

test('buildingSpec is deterministic per agent id', () => {
  expect(buildingSpec('aec566b4610f6fcdc')).toEqual(buildingSpec('aec566b4610f6fcdc'));
});

test('buildingSpec stays in range', () => {
  for (let i = 0; i < 500; i++) {
    const s = buildingSpec(`agent-${i}-${i * 7919}`);
    expect(s.width).toBeGreaterThanOrEqual(1.8);
    expect(s.width).toBeLessThanOrEqual(2.5);
    expect(s.depth).toBeGreaterThanOrEqual(1.8);
    expect(s.depth).toBeLessThanOrEqual(2.5);
    expect([1, 2, 3]).toContain(s.floors);
    expect(s.roofHeight).toBeGreaterThanOrEqual(0.7);
    expect(s.roofHeight).toBeLessThanOrEqual(1.1);
    expect(typeof s.chimney).toBe('boolean');
    expect([2, 3]).toContain(s.windowsPerRow);
  }
});

test('different ids give varied buildings', () => {
  const shapes = new Set(FIXTURE_AGENTS.map((id) => `${buildingSpec(id).floors}/${buildingSpec(id).width.toFixed(2)}`));
  expect(shapes.size).toBeGreaterThanOrEqual(3);
  const floors = new Set(Array.from({ length: 200 }, (_, i) => buildingSpec(`x${i}`).floors));
  expect(floors).toEqual(new Set([1, 2, 3]));
});

test('seededRandom is deterministic and in [0, 1)', () => {
  const a = seededRandom('s1');
  const b = seededRandom('s1');
  const xs = Array.from({ length: 50 }, () => a());
  expect(Array.from({ length: 50 }, () => b())).toEqual(xs);
  expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  expect(seededRandom('s2')()).not.toBe(xs[0]);
});

test('district labels', () => {
  expect(districtLabel('Explore', 2, 3)).toEqual({ title: 'Explore', count: '2/3 built' });
  expect(districtLabel('', 0, 1).title).toBe('agents');
  expect(districtLabel('grill:security', 1, 1).title).toBe('grill:security');
  expect(districtLabel('x'.repeat(30), 0, 0).title).toBe('x'.repeat(24) + '…');
  expect(districtLabel('y'.repeat(24), 0, 0).title).toBe('y'.repeat(24));
});
