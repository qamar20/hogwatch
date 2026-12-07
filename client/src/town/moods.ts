// Scene colours and light levels for each mood (design §5.1). Panels take their colours from
// CSS variables keyed on `data-mood`; this file is only what three.js draws.
import type { Mood } from '../state/mood';

export interface MoodSpec {
  exposure: number;
  /** Night paints the sky into the scene (bloom renders opaque); day leaves it to CSS. */
  sky?: [number, string][];
  hemisphere: { sky: string; ground: string; intensity: number };
  key: { color: string; intensity: number; position: [number, number, number] };
  bloom?: { strength: number; radius: number; threshold: number };
  plateTop: string;
  plateSide: string;
  road: string;
  roadLine?: string;
  plinth: string;
  metal: string;
  windowOff: string;
  windowOn: string;
  windowGlow: number;
  /** Fraction of a built building's windows lit (0 by day). */
  windowsLit: number;
  lampOff: string;
  lampOn: string;
  bulbGlow: number;
  /** Additive glow disc on the ground under each lamp (0 = none). */
  lampDisc: number;
  scaffold: string;
  plank: string;
  crane: string;
  craneDark: string;
  cone: string;
  hqWall: string;
  hqTrim: string;
  hqRoof: string;
  hqDoor: string;
  foreman: string;
  smoke: string;
  alert: string;
  /** Auto-mode permission check: amber, not the red alert. */
  check: string;
  failed: string;
  visor: string;
  vest: string;
  reflect: string;
  reflectGlow: number;
  robotBody: string;
  robotDark: string;
  leaf: string;
  leafDark: string;
  trunk: string;
  cloud?: string;
  paths?: { working: string; waiting: string; glow: number; radius: number };
  selection: string;
}

export const MOODS: Record<Mood, MoodSpec> = {
  day: {
    exposure: 1.05,
    hemisphere: { sky: '#dbeeff', ground: '#b7a98c', intensity: 1.3 },
    key: { color: '#fff1d6', intensity: 2.6, position: [12, 22, 8] },
    plateTop: '#c9dd9c',
    plateSide: '#9b8a6b',
    road: '#7d858c',
    roadLine: '#f5f0dc',
    plinth: '#d8d2c4',
    metal: '#8a939c',
    windowOff: '#5d7a96',
    windowOn: '#ffd27a',
    windowGlow: 1,
    windowsLit: 0,
    lampOff: '#fff4d6',
    lampOn: '#ffd27a',
    bulbGlow: 0,
    lampDisc: 0,
    scaffold: '#c7ccd1',
    plank: '#c79a5b',
    crane: '#f5b400',
    craneDark: '#3e4c59',
    cone: '#ff7a1a',
    hqWall: '#efe3cf',
    hqTrim: '#d8c6a6',
    hqRoof: '#b5523b',
    hqDoor: '#5a3b26',
    foreman: '#f5b400',
    smoke: '#ffffff',
    alert: '#e5484d',
    check: '#e39a1d',
    failed: '#e5484d',
    visor: '#38bdf8',
    vest: '#ff7a1a',
    reflect: '#f3f6f8',
    reflectGlow: 0.3,
    robotBody: '#e7ebef',
    robotDark: '#52606d',
    leaf: '#5cae4f',
    leafDark: '#3f8f45',
    trunk: '#8a5a33',
    cloud: '#ffffff',
    selection: '#1f2a37',
  },
  night: {
    exposure: 1.4,
    sky: [
      [0, '#1d3047'],
      [0.55, '#0f1b2b'],
      [1, '#070d16'],
    ],
    // Brighter than the spike's 1.6 / 1.05: its porch and street point lights are gone (design §5.3).
    hemisphere: { sky: '#7f97b8', ground: '#121a24', intensity: 2.4 },
    key: { color: '#cfe0ff', intensity: 1.5, position: [-10, 20, 12] },
    bloom: { strength: 0.35, radius: 0.4, threshold: 0.82 },
    plateTop: '#2d3b49',
    plateSide: '#141c25',
    road: '#1b232d',
    plinth: '#3d4a58',
    metal: '#6c7a8a',
    windowOff: '#1a2430',
    windowOn: '#ffbf69',
    windowGlow: 0.9,
    windowsLit: 0.6,
    lampOff: '#ffd59a',
    lampOn: '#ffa94d',
    bulbGlow: 1.4,
    lampDisc: 0.35,
    scaffold: '#7d8a99',
    plank: '#8a7358',
    crane: '#d9a033',
    craneDark: '#26303b',
    cone: '#ff8a3d',
    hqWall: '#77828f',
    hqTrim: '#5d6875',
    hqRoof: '#a24a36',
    hqDoor: '#2a2f36',
    foreman: '#ffb347',
    smoke: '#8a98a8',
    alert: '#ff5f57',
    check: '#ffb347',
    failed: '#ff5f57',
    visor: '#7fd6ff',
    vest: '#ff8a3d',
    reflect: '#e8f4ff',
    reflectGlow: 0.25,
    robotBody: '#c8d2dc',
    robotDark: '#3a4654',
    leaf: '#2f5a48',
    leafDark: '#244638',
    trunk: '#4a3a30',
    paths: { working: '#ffb347', waiting: '#ff5f57', glow: 1.7, radius: 0.05 },
    selection: '#eef3f8',
  },
};
