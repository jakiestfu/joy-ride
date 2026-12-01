/** Rendering integration for custom hosts; shaders and implementation caches remain private. */
export { Renderer } from '../rendering/renderer';
export { GroundLiquids } from '../rendering/fluid/ground-liquids';
export {
  defaultVehicleLighting,
  normalizeVehicleLighting,
} from '../rendering/vehicle/vehicle-lighting-config';
export type {
  VehicleLightingOptions,
  VehicleLightToggle,
} from '../rendering/vehicle/vehicle-lighting-config';
export { overlayLayers, overlayZIndex, installPageLayers } from '../rendering/scene/page-layers';
export type { OverlayLayer } from '../rendering/scene/page-layers';
export type { FluidQuality } from '../rendering/fluid/fluid-config';
export type { TirePaintMark, TirePaintSource } from '../rendering/marks/tire-paint';
export type {
  ScreenShakeProfileOverrides,
  ScreenShakeProfile,
  ScreenShakeEvent,
} from '../rendering/scene/screen-shake';
export type { SurfaceTone } from '../rendering/marks/skid-style';

export {
  ElectricitySimulation,
  electricityContains,
  electricityBounds,
} from '../rendering/weapons/electricity';
export type {
  ElectricPoint,
  ElectricSegment,
  ElectricityDomain,
  ElectricityDischarge,
  ElectricityEmission,
  ElectricityShape,
  ElectricityOptions,
} from '../rendering/weapons/electricity';
export { WebGLElectricity } from '../rendering/weapons/webgl-electricity';
export type { ElectricityStyle } from '../rendering/weapons/webgl-electricity';

export { applyRenderingSettings } from '../options/render-options';

export { loadRenderer } from '../rendering/load-renderer';
