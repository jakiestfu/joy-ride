export { entryFromMarker, markedInitialArrival } from './vehicle/entry-marker';
/** Framework-independent browser host. React presentation lives in @joy-ride/ui. */
export { BrowserSession } from './session/browser-session';
export { loadBrowserSession } from './session/load-session';
export { sessionOptionDefaults } from './session/session-option-policy';
export { vehicleReadout } from './vehicle/vehicle-readout';
export { driveHereArrival } from './vehicle/vehicle-arrival';
export {
  preferenceStorageKey,
  resolvePersistOptions,
  readRidePreferences,
  saveVehiclePreference,
  saveAudioPreference,
} from './session/preferences';
export type {
  PersistOptions,
  ResolvedPersistOptions,
  AudioPreference,
  RidePreferences,
} from './session/preferences';
export type { EngagementStopDetail } from './session/engagement';
export type { ObjectEventDetail, ObjectEventName } from './page/object-events';
export type {
  BrowserSessionOptions,
  BrowserSessionUpdate,
  BrowserSessionHandle,
  BrowserPresentation,
  BrowserState,
  CarAnchor,
  PageLiquidOptions,
  PageTarget,
  PlayerEntryOptions,
  PlayerEntryResult,
  ElementSource,
} from './contracts';
export type { VehicleHandle, VehicleSpawnOptions } from './page/page-playground';
export type { SceneObject, SceneObjectPreview, SceneObjectInspector } from './page/page-objects';

export type { PageDebrisTarget, PageDebrisHandle } from './page/page-debris';

export type { PickupEffectInput } from '@joy-ride/engine/vehicles';

export type {
  ObjectiveSpec,
  ObjectiveHandle,
  ObjectiveType,
  ObjectiveProgress,
  ObjectiveEventDetail,
} from '@joy-ride/engine/playground';
