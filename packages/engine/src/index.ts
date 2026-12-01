/** Small default engine API. Advanced host integrations have deliberate subsystem entries. */
export { GameWorld } from './game/game-world';
export { CanvasWorld } from './game/canvas/canvas-world';
export type {
  CanvasWorldOptions,
  CanvasWorldFrame,
  CanvasWorldSafeArea,
} from './game/canvas/canvas-world';
export type { CanvasLevel, LevelObject, LevelShape } from './game/canvas/canvas-level';
export { Simulation } from './vehicle/simulation';
export type { Controls, Vec2, VehicleMode } from './vehicle/simulation';
export { definePlayground } from './authoring/config/definitions';
export {
  createPlaygroundConfiguration,
  parsePlaygroundConfiguration,
} from './authoring/config/configuration';
export type { PlaygroundConfiguration } from './authoring/config/configuration';
export type {
  ObjectSpec,
  ObjectPatch,
  VehicleConfiguration,
  PlayerConfiguration,
  PlaygroundDefinitions,
  DeepReadonly,
  RouteSpec,
  ObjectiveSpec,
  ObjectiveHandle,
  ObjectiveType,
  ObjectiveProgress,
  ObjectiveEventDetail,
} from './authoring/config/contracts';
