'use client';

import {
  Component,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import type { PlaygroundConfiguration, RuntimeOptionsPatch } from '@joy-ride/engine/playground';
import type { MountOptions, RideController } from './contracts';
import { createMountedRide } from './mounted-ride';
import { getMountPreset, type MountPreset } from './configuration/presets';
export type { MountPreset } from './configuration/presets';

export {
  default,
  mount,
  getActive,
  getMountPreset,
  define,
  keyboardControls,
  overlayLayers,
  overlayZIndex,
  availableVehicleTools,
  getVehiclePreset,
  listVehicleOptions,
  listVehiclePresets,
  vehicleTools,
  publicDataAttributes,
  publicDataAttributeNames,
  publicDataAttributePrefixes,
} from './index';
export type {
  Appearance,
  DeepReadonly,
  ObjectPatch,
  ObjectSpec,
  ObjectiveSpec,
  ObjectiveHandle,
  ObjectiveType,
  ObjectiveProgress,
  ObjectiveEventDetail,
  PlayerConfiguration,
  PlaygroundConfiguration,
  RuntimeOptions,
  RuntimeOptionsPatch,
  VehicleHintOptions,
  SlotNumber,
  VehicleConfiguration,
  VehiclePatch,
} from '@joy-ride/engine/playground';
export type { VehicleHandle, VehicleSpawnOptions } from '@joy-ride/browser';
export type { PageTarget, PlayerEntryOptions, PlayerEntryResult } from '@joy-ride/browser';
export type {
  RideController,
  MountHostOptions,
  MountOptions,
  PlaygroundEventMap,
  PlaygroundState,
} from './contracts';
export type {
  DebrisOptions,
  DebrisKind,
  DebrisAnchor,
  DebrisHandle,
} from '@joy-ride/engine/debris';
export type { PageDebrisTarget, PageDebrisHandle } from '@joy-ride/browser';
export type { PickupEffectInput } from '@joy-ride/engine/vehicles';

export type JoyRideProps = {
  /** Initial driving focus requirement; shorthand for initialOptions.game.requireFocus. */
  requireFocus?: NonNullable<MountOptions['game']>['requireFocus'];
  /** Focus the driving area once on mount. */
  autoFocus?: NonNullable<MountOptions['game']>['autoFocus'];
  /** Initial preset defaults; initialOptions override them. Change key to apply a new preset. */
  preset?: MountPreset;
  /** Initial configuration; change the component's key to start a new experience. */
  initialOptions?: MountOptions | PlaygroundConfiguration;
  /** Live settings updates preserve the current vehicle, world, and progress. */
  settings?: RuntimeOptionsPatch;
  ref?: Ref<RideController | null>;
  onReady?: (ride: RideController) => void;
  onError?: (error: unknown) => void;
};

class RideErrorBoundary extends Component<
  { children: ReactNode; onError: (error: unknown) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Renders through the host React tree and owns the ride's lifetime. */
export const JoyRide = ({
  preset,
  initialOptions,
  requireFocus,
  autoFocus,
  settings,
  ref,
  onReady,
  onError,
}: JoyRideProps) => {
  const initial = useRef({ preset, options: initialOptions, requireFocus, autoFocus });
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  const [presentation, setPresentation] = useState<ReactNode>(null);
  const [controller, setController] = useState<RideController | null>(null);
  useImperativeHandle<RideController | null, RideController | null>(ref, () => controller, [
    controller,
  ]);

  useEffect(() => {
    let disposed = false;
    let ready = false;
    let ride: RideController;
    try {
      const options = initial.current.options ?? {};
      let resolved = options;
      if (initial.current.preset !== undefined) {
        const inherited = getMountPreset(
          initial.current.preset,
          'format' in options ? {} : options,
        );
        // Saved configurations already specify every runtime setting; their values win.
        if (!('format' in options)) resolved = inherited;
      }
      if (initial.current.requireFocus !== undefined || initial.current.autoFocus !== undefined) {
        const { requireFocus, autoFocus } = initial.current;
        resolved = {
          ...resolved,
          game: {
            ...resolved.game,
            ...(requireFocus !== undefined ? { requireFocus } : {}),
            ...(autoFocus !== undefined ? { autoFocus } : {}),
          },
        } as typeof resolved;
      }
      ride = createMountedRide(resolved, (target, onRenderError) => ({
        render: (children) =>
          setPresentation(
            createPortal(
              <RideErrorBoundary
                onError={(error) => {
                  onRenderError(error);
                  if (ready && !disposed) callbacks.current.onError?.(error);
                }}
              >
                {children}
              </RideErrorBoundary>,
              target,
            ),
          ),
        unmount: () => {
          setPresentation(null);
          setController((current) => (current === ride ? null : current));
        },
      }));
    } catch (error) {
      if (!callbacks.current.onError) throw error;
      callbacks.current.onError(error);
      return;
    }
    setController(ride);
    void ride.ready.then(
      () => {
        if (!disposed) {
          ready = true;
          callbacks.current.onReady?.(ride);
        }
      },
      (error: unknown) => {
        if (!disposed) callbacks.current.onError?.(error);
      },
    );
    return () => {
      disposed = true;
      ride.dispose();
    };
  }, []);

  useEffect(() => {
    if (!controller || !settings) return;
    try {
      controller.updateSettings(settings);
    } catch (error) {
      if (!callbacks.current.onError) throw error;
      callbacks.current.onError(error);
    }
  }, [controller, settings]);

  return presentation;
};
