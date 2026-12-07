// Night shift's dispatch paths: a glowing tube along the roads from the HQ to each busy lot,
// amber while the worker works, red while it waits for permission. Nothing by day.
import * as THREE from 'three';
import type { WireSession } from '../../../server/src/types';
import type { Mood } from '../state/mood';
import type { TownLayout } from './layout';
import { MOODS } from './moods';
import { tagged } from './parts';
import { dispatchRoute } from './streets';

type Tone = 'working' | 'waiting';
const HEIGHT = 0.12;

export class PathLayer {
  readonly group = tagged(new THREE.Group(), 'paths');
  private readonly entries = new Map<string, { mesh: THREE.Mesh; tone: Tone }>();

  constructor(private readonly mood: Mood) {}

  sync(session: WireSession, layout: TownLayout): void {
    const spec = MOODS[this.mood].paths;
    const wanted = new Map<string, Tone>();
    if (spec) {
      for (const w of session.workers) {
        if (w.status === 'waiting' && !w.permissionCheck) wanted.set(w.id, 'waiting');
        else if (w.status === 'waiting') wanted.set(w.id, 'working');
        else if (w.status === 'tool' || w.status === 'thinking') wanted.set(w.id, 'working');
      }
    }
    for (const [id, entry] of this.entries) {
      if (wanted.get(id) === entry.tone) continue;
      this.remove(id);
    }
    if (!spec) return;
    for (const [id, tone] of wanted) {
      if (this.entries.has(id)) continue;
      const route = dispatchRoute(layout, id);
      if (route.length < 2) continue;
      const curve = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < route.length; i++) {
        curve.add(new THREE.LineCurve3(new THREE.Vector3(route[i - 1].x, HEIGHT, route[i - 1].z), new THREE.Vector3(route[i].x, HEIGHT, route[i].z)));
      }
      const color = tone === 'waiting' ? spec.waiting : spec.working;
      const mesh = tagged(
        new THREE.Mesh(
          new THREE.TubeGeometry(curve, route.length * 24, spec.radius, 6, false),
          new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: spec.glow }),
        ),
        'path',
        { agentId: id },
      );
      this.group.add(mesh);
      this.entries.set(id, { mesh, tone });
    }
  }

  /** A gentle pulse; steady under reduced motion. */
  tick(now: number, reducedMotion: boolean): void {
    const spec = MOODS[this.mood].paths;
    if (!spec) return;
    const pulse = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(now / 400);
    for (const { mesh } of this.entries.values()) (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = spec.glow * pulse;
  }

  private remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.group.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    (entry.mesh.material as THREE.Material).dispose();
    this.entries.delete(id);
  }

  dispose(): void {
    for (const id of [...this.entries.keys()]) this.remove(id);
  }
}
