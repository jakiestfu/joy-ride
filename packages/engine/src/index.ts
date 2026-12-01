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
export { definePlayground } from './playground/definitions';
export {
  createPlaygroundConfiguration,
  parsePlaygroundConfiguration,
} from './playground/configuration';
export type { PlaygroundConfiguration } from './playground/configuration';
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
} from './playground/contracts';
