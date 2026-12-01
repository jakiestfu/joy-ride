import type { Renderer } from '../rendering/renderer';
import type { DriveSettings } from './catalog';

/** Each renderer consumes its part of the shared options through the same bindings. */
const bindings = {
  quality: (renderer, value) => renderer.setQuality(value),
  lighting: (renderer, value) => renderer.setVehicleLighting(value ?? {}),
  tireSmoke: (renderer, value) => renderer.setTireSmokeEnabled(value),
  vehicleShadows: (renderer, value) => renderer.setVehicleShadowsEnabled(value),
  sparks: (renderer, value) => renderer.setSparksEnabled(value),
  screenShake: (renderer, value) => renderer.setScreenShakeEnabled(value),
  surfaceTone: (renderer, value) => renderer.setSurfaceTone(value),
  debug: (renderer, value) => renderer.setDebugEnabled(value),
  showVehicleMarkers: (renderer, value) => renderer.setShowVehicleMarkers(value),
  deform: (renderer, value) => renderer.setDeformEnabled(value),
} satisfies { [K in keyof DriveSettings]?: (renderer: Renderer, value: DriveSettings[K]) => void };
type RenderSettings = Pick<DriveSettings, keyof typeof bindings>;
export function applyRenderingSettings(
  renderer: Renderer,
  next: RenderSettings,
  previous?: RenderSettings,
) {
  for (const key of Object.keys(bindings) as (keyof typeof bindings)[]) {
    if (!previous || next[key] !== previous[key]) {
      const apply = bindings[key] as (renderer: Renderer, value: unknown) => void;
      apply(renderer, next[key]);
    }
  }
}
