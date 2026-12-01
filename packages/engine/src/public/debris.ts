/** Seeded paper and leaf debris, independent of DOM geometry and rendering. */
export { Debris, debrisKinds, debrisAnchors, validateDebrisOptions } from '../effects/debris';
export { drawDebris } from '../rendering/debris/debris-painter';
export type {
  DebrisKind,
  DebrisAnchor,
  DebrisOptions,
  DebrisBounds,
  DebrisVector,
  DebrisParticle,
  DebrisVehicle,
  DebrisHandle,
} from '../effects/debris';
