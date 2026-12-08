import { keyboardControls } from '@joy-ride/engine/input';
import { definePlayground } from '@joy-ride/engine/playground';
import { overlayLayers, overlayZIndex } from '@joy-ride/engine/rendering';
import {
  availableVehicleTools,
  getVehiclePreset,
  listVehicleOptions,
  listVehiclePresets,
  vehicleTools,
} from '@joy-ride/engine/vehicles';
import { getActive, mount } from './mount';
import { getMountPreset } from './configuration/presets';
export type { MountPreset } from './configuration/presets';
export { mount, getActive, getMountPreset };
export {
  keyboardControls,
  definePlayground as define,
  overlayLayers,
  overlayZIndex,
  availableVehicleTools,
  getVehiclePreset,
  listVehicleOptions,
  listVehiclePresets,
  vehicleTools,
};
export {
  publicDataAttributes,
  publicDataAttributeNames,
  publicDataAttributePrefixes,
} from './configuration/public-attributes';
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
export type { EngagementStopDetail } from '@joy-ride/browser';
export type { VehicleHandle, VehicleSpawnOptions } from '@joy-ride/browser';
export type { PageTarget, PlayerEntryOptions, PlayerEntryResult } from '@joy-ride/browser';
export type {
  RideController,
  MountHostOptions,
  MountOptions,
  PlaygroundEventMap,
  PlaygroundState,
} from './contracts';
/** Keep the runtime API available as the default export for bundled hosts. */
const api = {
  mount,
  getMountPreset,
  vehicleTools,
  availableVehicleTools,
  overlayLayers,
  overlayZIndex,
  define: definePlayground,
  get active() {
    return getActive();
  },
  listVehiclePresets,
  listVehicleOptions,
  getVehiclePreset,
  keyboardControls,
};

export default api;

export type {
  DebrisOptions,
  DebrisKind,
  DebrisAnchor,
  DebrisHandle,
} from '@joy-ride/engine/debris';
export type { PageDebrisTarget, PageDebrisHandle } from '@joy-ride/browser';

export type { PickupEffectInput } from '@joy-ride/engine/vehicles';
