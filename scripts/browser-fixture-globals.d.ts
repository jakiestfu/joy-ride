import type { FocusAudit } from '../tests/browser/fixtures/focus';
import type { RecordingCapture } from '../tests/browser/fixtures/recording-capture';
import type { SceneCapture } from '../tests/browser/fixtures/scene-capture';
import type { PickupReview } from '../tests/browser/fixtures/pickup-shimmer';
import type { ObjectiveReview } from '../tests/browser/fixtures/objectives';
import type { BrowserSession } from '../packages/browser/src/session/browser-session';
import type { GameWorld } from '../packages/engine/src/game/game-world';
import type { DomCollisions } from '../packages/engine/src/physics/dom-collisions';
import type { RideController } from '../packages/embed/src/contracts';
import type { PickupPulse } from '../packages/engine/src/vehicle/pickup-effect';

declare global {
  interface Performance {
    readonly memory?: { usedJSHeapSize: number };
  }
  interface Window {
    __driveDrawCounts?: Record<string, number>;
    __drivePerf?: Record<string, { count: number; ms: number; max: number }>;
    __driveGpu?: Record<string, { count: number; ms: number; max: number; samples: number[] }>;
    __driveGpuSupported?: boolean;
    __breakableCollisions?: DomCollisions;
    focusAudit: FocusAudit;
    ride: RideController;
    sceneCapture: SceneCapture;
    recordingCapture: RecordingCapture;
    pickupReview: PickupReview;
    objectiveReview: ObjectiveReview;
    driveReview: { world: GameWorld; session: BrowserSession; collected?: readonly PickupPulse[] };
    $RefreshReg$: (...args: unknown[]) => void;
    $RefreshSig$: () => <T>(type: T) => T;
    __vite_plugin_react_preamble_installed__: boolean;
  }
}
