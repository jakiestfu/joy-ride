import { applyRenderingSettings, type Renderer } from '@joy-ride/engine/rendering';
import type { normalizeSessionOptions } from './session-options';
type SessionOptions = ReturnType<typeof normalizeSessionOptions>;
export function applySessionRenderOptions(
  renderer: Renderer,
  next: SessionOptions,
  previous?: SessionOptions,
) {
  applyRenderingSettings(renderer, next, previous);
  if (!previous || previous.showVehicle !== next.showVehicle)
    renderer.primaryVehicleVisible = next.showVehicle;
  if (!previous) renderer.setAbsoluteViewport();
  if (!previous || previous.screenShakeProfiles !== next.screenShakeProfiles)
    renderer.setScreenShakeProfiles(next.screenShakeProfiles);
}
