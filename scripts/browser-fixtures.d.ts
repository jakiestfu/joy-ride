import type { SceneCapture } from '../packages/ui/tests/browser/fixtures/scene-capture';
import type { PickupReview } from '../packages/ui/tests/browser/fixtures/pickup-shimmer';
import type { ObjectiveReview } from '../packages/ui/tests/browser/fixtures/objectives';
import type { BrowserSession } from '../packages/browser/src/session/browser-session';
import type { GameWorld } from '../packages/game/src/game/game-world';
import type { PickupPulse } from '../packages/game/src/vehicle/pickup-effect';

declare global {
  interface Window {
    __driveDrawCounts: Record<string, number>;
    sceneCapture: SceneCapture;
    pickupReview: PickupReview;
    objectiveReview: ObjectiveReview;
    driveReview: { world: GameWorld; session: BrowserSession; collected?: readonly PickupPulse[] };
    $RefreshReg$: (...args: unknown[]) => void;
    $RefreshSig$: () => <T>(type: T) => T;
    __vite_plugin_react_preamble_installed__: boolean;
  }
}
