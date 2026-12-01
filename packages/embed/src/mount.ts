import { createRoot } from 'react-dom/client';
import type { PlaygroundConfiguration } from '@joy-ride/engine/playground';
import type { MountOptions, RideController } from './contracts';
import { createMountedRide, getActive as readActive } from './mounted-ride';

export const getActive = (): RideController | undefined => readActive();

export const mount = (input: MountOptions | PlaygroundConfiguration = {}): RideController =>
  createMountedRide(input, (target, onUncaughtError) => createRoot(target, { onUncaughtError }));
