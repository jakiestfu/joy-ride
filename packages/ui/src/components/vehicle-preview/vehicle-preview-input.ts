import type { Controls } from '@joy-ride/engine/simulation';

/** A parked night preview holds the brake to illuminate the editable rear lamps. */
export function vehiclePreviewInput(moving: boolean, dark: boolean): Controls {
  return { throttle: moving ? 1 : 0, steer: 0, action: dark && !moving, boost: false };
}
