/** Advanced world ownership and host integration. Browser setup lives in @joy-ride/browser. */
export { GameWorld, GameCheckpoint } from '../game/game-world';
export type { GameState, StepInput, VehicleSpawn } from '../game/game-world';
export { GameLoop } from '../game/game-loop';
export { PresentedFrameRate } from '../game/presented-frame-rate';
export { GameEvents, snapshotGameEvent } from '../game/game-events';
export type { GameEvent } from '../game/game-events';
export { CanvasWorld } from '../game/canvas/canvas-world';
export type {
  CanvasWorldOptions,
  CanvasWorldFrame,
  CanvasWorldSafeArea,
} from '../game/canvas/canvas-world';
export { CanvasScene } from '../game/canvas/canvas-scene';
export { validateLevel } from '../game/canvas/canvas-level';
export type { CanvasLevel, LevelObject, LevelShape } from '../game/canvas/canvas-level';
export {
  EmptySceneGeometry,
  worldToScene,
  sceneToWorld,
  worldPixelsPerMeter,
} from '../game/scene-geometry';
export type {
  SceneGeometry,
  SceneRect,
  SceneHit,
  SceneArcTarget,
  CollisionImpact,
} from '../game/scene-geometry';
export { invokeHost } from '../game/host-callbacks';
export { cloneState } from '../state/clone-state';

export { SlowMo } from '../game/slow-mo';
export type { SlowMoOptions, SlowMoCurve, SlowMoState } from '../game/slow-mo';
