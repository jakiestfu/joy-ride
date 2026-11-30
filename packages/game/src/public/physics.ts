/** Scene contact adapters and authored liquids; bitmap/cache implementations remain private. */
export { DomCollisions } from '../physics/dom-collisions';
export type { CollisionImpact, ProjectileHit } from '../physics/dom-collisions';
export { maskDocumentBounds, maskOverlapsRect } from '../physics/vehicle/vehicle-mask';
export {
  defineLiquid,
  liquidColor,
  liquidKind,
  liquidConfig,
} from '../physics/liquid/liquid-config';
export type {
  BuiltinLiquidKind,
  LiquidFamily,
  LiquidColor,
  LiquidColorInput,
  LiquidDefinition,
  LiquidKind,
  LiquidSource,
  LiquidPourOptions,
  DefineLiquidOptions,
} from '../physics/liquid/liquid-config';
export { combustibleConfig, combustibleStage } from '../physics/combustion/combustible';
export type { CombustibleStage } from '../physics/combustion/combustible';
export { rocketImpactDefaults, rocketAreaImpact } from '../physics/collision/area-impact';
export type { AreaImpact } from '../physics/collision/area-impact';
