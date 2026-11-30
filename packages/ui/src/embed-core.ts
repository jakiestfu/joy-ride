import { lazy } from 'react';
import { loadBrowserSession } from '@joy-ride/browser';

export const JoyRide = lazy(async () => {
  const [{ createJoyRide }, createSession] = await Promise.all([
    import('./components/canvas/JoyRideView'),
    loadBrowserSession(),
  ]);
  return { default: createJoyRide(createSession) };
});
export { VehicleHint } from './components/overlays/VehicleHint';
export type { JoyRideHandle } from './components/canvas/JoyRide';
