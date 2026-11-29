// The whole static town at one moment: ground plus buildings. The live view (TownView) keeps
// the layers separately so it can update them in place; this composes them for tests and
// one-off renders.
import type * as THREE from 'three';
import type { WireSession } from '../../../server/src/types';
import { BuildingLayer } from './buildings';
import { buildGround } from './ground';
import type { TownLayout } from './layout';

export { disposeTown } from './parts';

export function buildTown(session: WireSession, layout: TownLayout): THREE.Group {
  const town = buildGround(session, layout);
  town.userData.kind = 'town';
  const buildings = new BuildingLayer();
  buildings.sync(session, layout, 0);
  town.add(buildings.group);
  return town;
}
