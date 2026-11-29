// The building layer: one group per agent, kept across updates. A group's children are
// replaced only when its state changes; a scaffold that finishes rises with a small bounce.
import * as THREE from 'three';
import type { WireSession } from '../../../server/src/types';
import { riseScale, RISE_MS } from './anim';
import type { TownLayout } from './layout';
import { building, type BuildingState, knownState, materials, PAD_TOP, tagged } from './parts';
import type { Mood } from '../state/mood';
import { districtColors } from './style';

interface Entry {
  group: THREE.Group;
  state: BuildingState;
  riseStartedAt?: number;
}

export class BuildingLayer {
  readonly group = tagged(new THREE.Group(), 'buildings');
  private readonly paint: ReturnType<typeof materials>;
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly mood: Mood = 'day') {
    this.paint = materials(mood);
  }

  sync(session: WireSession, layout: TownLayout, now: number): void {
    const districtIndex = new Map(layout.districts.map((d) => [d.name, d.index]));
    const present = new Set<string>();

    for (const lot of layout.buildings) {
      present.add(lot.id);
      const state = knownState(session.buildings.find((b) => b.agentId === lot.id)?.state);
      const entry = this.entries.get(lot.id);
      if (entry && entry.state === state) continue;

      const colors = districtColors(districtIndex.get(lot.district) ?? 0, this.mood);
      const fresh = building(this.paint, lot.id, state, lot.district, colors, this.mood);
      if (!entry) {
        fresh.position.set(lot.x, PAD_TOP, lot.z);
        this.group.add(fresh);
        this.entries.set(lot.id, { group: fresh, state });
        continue;
      }
      // Same group object, new children: keeps references (selection, tags) stable.
      for (const child of [...entry.group.children]) {
        entry.group.remove(child);
        disposeGeometries(child);
      }
      entry.group.add(...fresh.children);
      entry.group.userData = fresh.userData;
      entry.riseStartedAt = entry.state === 'scaffold' && state === 'built' ? now : undefined;
      entry.group.scale.y = entry.riseStartedAt === undefined ? 1 : riseScale(now, now, false);
      entry.state = state;
    }

    for (const [id, entry] of this.entries) {
      if (present.has(id)) continue;
      this.group.remove(entry.group);
      disposeGeometries(entry.group);
      this.entries.delete(id);
    }
  }

  /** Advances rise animations. Returns whether any building is still rising. */
  tick(now: number, reducedMotion: boolean): boolean {
    let rising = false;
    for (const entry of this.entries.values()) {
      if (entry.riseStartedAt === undefined) continue;
      entry.group.scale.y = riseScale(entry.riseStartedAt, now, reducedMotion);
      if (reducedMotion || now - entry.riseStartedAt >= RISE_MS) {
        entry.group.scale.y = 1;
        entry.riseStartedAt = undefined;
      } else {
        rising = true;
      }
    }
    return rising;
  }

  /** The agent id of the building `object` belongs to, if any. */
  pick(object: THREE.Object3D): string | undefined {
    for (let o: THREE.Object3D | null = object; o; o = o.parent) {
      if (o.userData.kind === 'building' && typeof o.userData.agentId === 'string') return o.userData.agentId;
      if (o === this.group) break;
    }
    return undefined;
  }

  dispose(): void {
    disposeGeometries(this.group);
    this.paint.dispose();
    this.entries.clear();
  }
}

function disposeGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      o.geometry.dispose();
      // Outline materials are not cached by `paint`; free them with their geometry.
      if (o instanceof THREE.LineSegments) (o.material as THREE.Material).dispose();
    }
  });
}
