// The worker layer: a robot and a name tag per worker, plus the foreman's tag over the hut.
// Objects are kept across updates; positions come from workerPose on every tick.
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { AgentStatus, WireAgent, WireSession } from '../../../server/src/types';
import type { Mood } from '../state/mood';
import { MOODS } from './moods';
import type { TownLayout } from './layout';
import { type Phase, workerPose } from './motion';
import { foremanRobot, materials, PAD_TOP, tagged } from './parts';
import { districtColors } from './style';
import { iconSvg } from '../icons';
import { sessionProgress } from '../state/progress';
import { type CardContent, cardContent } from './tags';

const MOVING: Phase[] = ['walking-in', 'lingering', 'walking-out'];

/** A worker robot: rounded body and head, visor, hard hat in `color`, arms, and a wrench. */
export function makeRobot(color: string, paint = materials(), mood: Mood = paint.mood): THREE.Group {
  const m = MOODS[mood];
  const robot = tagged(new THREE.Group(), 'robot');
  const s = new THREE.Group();
  s.scale.setScalar(1.3);
  robot.add(s);
  const part = (w: number, h: number, d: number, c: string, x: number, y: number, z: number, r = 0.1) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), paint(c));
    mesh.castShadow = true;
    mesh.position.set(x, y, z);
    s.add(mesh);
    return mesh;
  };
  part(0.42, 0.4, 0.32, m.robotBody, 0, 0.42, 0);
  part(0.12, 0.2, 0.12, m.robotDark, -0.11, 0.12, 0, 0.05);
  part(0.12, 0.2, 0.12, m.robotDark, 0.11, 0.12, 0, 0.05);
  part(0.4, 0.3, 0.32, m.robotBody, 0, 0.8, 0);
  // Each robot owns its visor material: its colour follows the agent's status.
  const visor = tagged(
    new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.09, 0.04),
      new THREE.MeshStandardMaterial({ color: m.visor, emissive: m.visor, emissiveIntensity: 1.2 }),
    ),
    'visor',
  );
  visor.position.set(0, 0.82, 0.17);
  s.add(visor);
  const hat = tagged(new THREE.Group(), 'hat');
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint(color));
  crown.position.y = 0.94;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 16), paint(color));
  brim.position.set(0, 0.95, 0.02);
  crown.castShadow = brim.castShadow = true;
  hat.add(crown, brim);
  s.add(hat);
  part(0.09, 0.28, 0.09, m.robotDark, -0.27, 0.42, 0, 0.04);
  // Right arm: down while idle; raised with a wrench during a tool call.
  const down = part(0.09, 0.28, 0.09, m.robotDark, 0.27, 0.42, 0, 0.04);
  down.userData.kind = 'armDown';
  const wrench = tagged(new THREE.Group(), 'wrench');
  const arm = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.28, 0.09, 2, 0.04), paint(m.robotDark));
  arm.position.set(0.27, 0.5, 0.06);
  arm.rotation.x = -1.1;
  const tool = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), paint(m.metal));
  tool.position.set(0.27, 0.62, 0.3);
  wrench.add(arm, tool);
  wrench.visible = false;
  s.add(wrench);
  return robot;
}

/** Visor red while waiting; wrench raised while in a tool call. */
export function setRobotStatus(robot: THREE.Object3D, status: AgentStatus, mood: Mood, check = false): void {
  const m = MOODS[mood];
  robot.traverse((o) => {
    if (o.userData.kind === 'visor') {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const color = status === 'waiting' ? (check ? m.check : m.alert) : status === 'failed' ? m.failed : m.visor;
      mat.color.set(color);
      mat.emissive.set(color);
    }
    if (o.userData.kind === 'wrench') o.visible = status === 'tool';
    if (o.userData.kind === 'armDown') o.visible = status !== 'tool';
  });
}

function makeTag(agentId: string, onSelect?: (id: string) => void): CSS2DObject {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'agent-tag card';
  element.dataset.agentId = agentId;
  const tag = tagged(new CSS2DObject(element), 'agentTag', { agentId });
  tag.center.set(0.5, 1); // the card's bottom edge sits on the anchor, above the robot
  element.addEventListener('click', () => {
    const id = tag.userData.agentId as string;
    if (id) onSelect?.(id);
  });
  return tag;
}

const el = (tag: string, cls: string, text?: string) => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Rebuilds a label card's children from its content (agent text only via textContent). */
function fillCard(element: HTMLElement, c: CardContent, foreman: boolean): void {
  const head = el('div', 'row');
  if (foreman) {
    const badge = el('span', 'badge');
    badge.innerHTML = iconSvg('clipboard');
    head.append(badge);
  }
  head.append(el('b', 'name', c.title), el('span', 'role', c.chip));
  const glyphs = () => c.glyphs.map((g) => iconSvg(g.glyph, g.on ? 'on' : '')).join('');
  const timer = c.timer ?? c.built;

  // Collapsed: one row — name, current tool, spinner, timer.
  if (!c.expanded) {
    const tools = el('span', 'tools inline');
    tools.innerHTML = glyphs();
    head.append(tools);
    if (c.spinner) head.append(el('span', 'spin'));
    if (timer) head.append(el('span', 't', timer));
    element.replaceChildren(head);
    return;
  }
  const parts: HTMLElement[] = [head];
  // Waiting or failed: one alert line — tool icon, text, timer.
  if (c.tone === 'waiting' || c.tone === 'checking' || c.tone === 'failed') {
    const alert = el('div', 'alertline');
    alert.innerHTML = glyphs();
    alert.append(el('span', '', c.line ?? ''));
    if (timer) alert.append(el('span', 't', timer));
    parts.push(alert);
    element.replaceChildren(...parts);
    return;
  }
  if (c.line) parts.push(el('div', 'task', c.line));
  if (c.glyphs.length || c.spinner || timer) {
    const tools = el('div', 'row tools');
    tools.innerHTML = glyphs();
    if (c.spinner) tools.append(el('span', 'spin'));
    if (timer) tools.append(el('span', 't', timer));
    parts.push(tools);
  }
  element.replaceChildren(...parts);
}

interface Entry {
  robot: THREE.Group;
  tag: CSS2DObject;
  lastText: string;
  lastStatus?: string;
}

/** Where the foreman stands: on the HQ steps, facing the town (relative to the hut). */
export const FOREMAN_SPOT = { x: -0.6, z: 2.35 };

export class WorkerLayer {
  readonly group = tagged(new THREE.Group(), 'workers');
  private readonly paint: ReturnType<typeof materials>;
  private readonly entries = new Map<string, Entry>();
  private readonly foremanTag: CSS2DObject;
  readonly foreman: THREE.Group;
  private foremanStatus?: string;
  private foremanText = '';
  private readonly ring: THREE.Mesh;
  private session?: WireSession;
  private layout?: TownLayout;
  private selected: string | null = null;

  constructor(
    private readonly onSelect?: (id: string) => void,
    private readonly mood: Mood = 'day',
  ) {
    this.paint = materials(mood);
    this.foreman = foremanRobot(this.paint);
    this.foremanTag = makeTag('', onSelect);
    this.foremanTag.position.y = 2.55;
    this.foreman.add(this.foremanTag);
    this.group.add(this.foreman);
    this.ring = tagged(
      new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 32), this.paint(MOODS[mood].selection)),
      'selectionRing',
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.02;
    this.ring.visible = false;
  }

  sync(session: WireSession, layout: TownLayout): void {
    this.session = session;
    this.layout = layout;
    this.foremanTag.userData.agentId = session.foreman.id;
    this.foremanTag.element.dataset.agentId = session.foreman.id;
    this.foreman.userData.agentId = session.foreman.id;
    this.foreman.position.set(layout.hut.x + FOREMAN_SPOT.x, PAD_TOP + 0.4, layout.hut.z + FOREMAN_SPOT.z);

    const districtIndex = new Map(layout.districts.map((d) => [d.name, d.index]));
    const present = new Set<string>();
    for (const worker of session.workers) {
      present.add(worker.id);
      if (this.entries.has(worker.id)) continue;
      const district = layout.buildings.find((b) => b.id === worker.id)?.district ?? worker.type;
      const robot = makeRobot(districtColors(districtIndex.get(district) ?? 0, this.mood).roof, this.paint);
      robot.userData.agentId = worker.id;
      const tag = makeTag(worker.id, this.onSelect);
      tag.position.y = 1.55;
      robot.add(tag);
      this.group.add(robot);
      this.entries.set(worker.id, { robot, tag, lastText: '' });
    }
    for (const [id, entry] of this.entries) {
      if (present.has(id)) continue;
      if (this.ring.parent === entry.robot) entry.robot.remove(this.ring);
      this.group.remove(entry.robot);
      entry.tag.element.remove();
      entry.robot.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      this.entries.delete(id);
    }
    this.setSelected(this.selected);
  }

  /** Places robots and refreshes tags. Returns whether anyone is walking or lingering. */
  tick(now: number, reducedMotion: boolean): boolean {
    const session = this.session;
    const layout = this.layout;
    if (!session || !layout) return false;
    let moving = false;
    let running = 0;
    for (const worker of session.workers) {
      if (worker.status !== 'done' && worker.status !== 'failed') running += 1;
      const entry = this.entries.get(worker.id);
      if (!entry) continue;
      const lot = layout.buildings.find((b) => b.id === worker.id) ?? layout.hut;
      const pose = workerPose(worker, lot, now, reducedMotion);
      const walking = pose.phase === 'walking-in' || pose.phase === 'walking-out';
      const bob = walking && !reducedMotion ? 0.06 * Math.abs(Math.sin(now / 90)) : 0;
      entry.robot.position.set(pose.x, PAD_TOP + bob, pose.z);
      entry.robot.rotation.y = pose.heading;
      entry.robot.visible = pose.visible;
      entry.tag.visible = pose.visible;
      if (MOVING.includes(pose.phase)) moving = true;
      const look = `${worker.status}${worker.permissionCheck ? ':check' : ''}`;
      if (entry.lastStatus !== look) {
        setRobotStatus(entry.robot, worker.status, this.mood, worker.permissionCheck);
        entry.lastStatus = look;
      }
      entry.lastText = this.render(entry.tag, worker, now, 0, entry.lastText);
    }
    if (this.foremanStatus !== session.foreman.status) {
      setRobotStatus(this.foreman, session.foreman.status, this.mood);
      this.foremanStatus = session.foreman.status;
    }
    this.foremanText = this.render(this.foremanTag, session.foreman, now, running, this.foremanText);
    return moving;
  }

  private render(tag: CSS2DObject, agent: WireAgent, now: number, running: number, last: string): string {
    const session = this.session!;
    const foreman = agent.kind === 'foreman';
    const progress = foreman ? sessionProgress(session) : undefined;
    const c = cardContent(agent, {
      now,
      running,
      selected: agent.id === this.selected,
      built: progress ? `${progress.built} of ${progress.total} built` : undefined,
      districtName: foreman ? undefined : this.layout?.buildings.find((b) => b.id === agent.id)?.district,
    });
    const text = JSON.stringify(c);
    if (text !== last) {
      fillCard(tag.element, c, foreman);
      tag.element.classList.forEach((cls) => cls.startsWith('tone-') && tag.element.classList.remove(cls));
      tag.element.classList.add(`tone-${c.tone}`);
      tag.element.classList.toggle('expanded', c.expanded);
      tag.element.classList.toggle('boss', foreman);
    }
    return text;
  }

  setSelected(agentId: string | null): void {
    this.selected = agentId;
    const tags = [this.foremanTag, ...[...this.entries.values()].map((e) => e.tag)];
    for (const tag of tags) tag.element.classList.toggle('selected', agentId !== null && tag.userData.agentId === agentId);
    const entry = agentId ? this.entries.get(agentId) : undefined;
    this.ring.parent?.remove(this.ring);
    this.ring.visible = Boolean(entry);
    if (entry) entry.robot.add(this.ring);
  }

  /** The agent id of the robot `object` belongs to, if any. */
  pick(object: THREE.Object3D): string | undefined {
    for (let o: THREE.Object3D | null = object; o; o = o.parent) {
      if ((o.userData.kind === 'robot' || o.userData.kind === 'foremanRobot') && typeof o.userData.agentId === 'string') return o.userData.agentId;
      if (o === this.group) break;
    }
    return undefined;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof CSS2DObject) o.element.remove();
    });
    this.ring.geometry.dispose();
    this.paint.dispose();
    this.entries.clear();
  }
}
