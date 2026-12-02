/** Vehicle authoring, catalogs and driver-facing entities. */
export {
  vehiclePresets,
  minimumTurnRadius,
  serviceBrakeDeceleration,
  vehicleLightMounts,
  machineGunProfile,
  vehicleCategories,
} from '../vehicle/presets';
export type {
  VehiclePreset,
  VehicleCategory,
  VehicleGeometry,
  RoofRocketMount,
  HornProfile,
  VehicleLightMount,
  VehicleLightMounts,
  MachineGunProfile,
  FlamethrowerProfile,
  RocketWeaponProfile,
  ExhaustLayout,
} from '../vehicle/presets';
export {
  listVehiclePresets,
  getVehiclePreset,
  listVehicleOptions,
  copyVehiclePreset,
  parseVehiclePreset,
  saveVehiclePreset,
  deleteVehiclePreset,
  isCustomVehicle,
  isOverriddenVehicle,
} from '../vehicle/catalog';
export { VehicleEntity } from '../vehicle/vehicle-entity';
export { vehicleReadout } from '../vehicle/vehicle-readout';
export { defaultVehicleSlots, normalizeVehicleSlots } from '../vehicle/slots';
export type {
  VehicleSlots,
  VehicleSlot,
  SlotNumber,
  SlotActivation,
  VehicleSlotAction,
  LiquidSlot,
  ToolSlot,
} from '../vehicle/slots';
export {
  vehicleTools,
  availableVehicleTools,
  numberedVehicleSlots,
  filterVehicleToolControls,
} from '../vehicle/tools';
export type { VehicleTool, VehicleToolDefinition } from '../vehicle/tools';
export { vehicleStats } from '../vehicle/stats';
export type { VehicleStat } from '../vehicle/stats';
export { Odometer, emptyDistanceReadout } from '../vehicle/odometer';
export type { DistanceReadout, DistanceDpiMode } from '../vehicle/odometer';
export {
  vehicleImageFootprint,
  vehicleFromSpriteAlpha,
  vehicleSpriteMetrics,
} from '../vehicle/image-footprint';
export { VehicleStatusEffects, vehicleStatusEffects } from '../vehicle/status-effects';
export {
  lightningDefaults,
  lightningProfile,
  lightningRangeM,
  lightningTargetScore,
} from '../vehicle/lightning';
export type { LightningProfile } from '../vehicle/lightning';
export type { StatusEffectDefinition, VehicleModifier } from '../vehicle/status-effects';

export type { PickupEffectInput } from '../vehicle/pickup-effect';

export { vehicleExhaustMounts } from '../vehicle/exhaust-mounts';
export type { VehicleExhaustMount } from '../vehicle/exhaust-mounts';
