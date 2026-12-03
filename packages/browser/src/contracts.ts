import type { GameCheckpoint, GameState, GameWorld, SlowMoOptions } from '@joy-ride/engine/engine';
import type {
  ScreenShakeProfileOverrides,
  TirePaintMark,
  VehicleLightingOptions,
  VehicleLightToggle,
} from '@joy-ride/engine/rendering';
import type { EngineAudio } from '@joy-ride/engine/audio';

import type { Controls, Vec2, VehicleMode } from '@joy-ride/engine/simulation';
import type { DistanceReadout, VehicleEntity, VehiclePreset } from '@joy-ride/engine/vehicles';

import type {
  ObjectPatch,
  CoreOptionsPatch,
  PlaygroundDefinitions,
  PlaygroundRegistry,
} from '@joy-ride/engine/playground';

import type {
  LiquidColor,
  LiquidKind,
  LiquidSource,
  LiquidColorInput,
  LiquidPourOptions,
} from '@joy-ride/engine/physics';
import type { PagePlayground } from './page/page-playground';
import type { sessionMountFields } from './session/session-option-policy';
export type ElementSource = { readonly current: HTMLElement | null };
/** A page location in document CSS pixels, or an element selected from the document. */
export type PageTarget = Element | string | { xPx: number; yPx: number };
export type PageLiquidOptions = Omit<LiquidPourOptions, 'at'> & { at: PageTarget };
export type PlayerEntryOptions = {
  target: PageTarget;
  /** Wait this many milliseconds before starting the entrance; defaults to 0. */
  delayMs?: number;
  /** Fractions of the target box; omitted values center the destination. */
  stopAt?: { x?: number; y?: number; offsetXPx?: number; offsetYPx?: number };
  approach?: {
    /** Document-space direction of travel, in radians. */
    angleRad?: number;
    distancePx?: number;
    /** Omit to derive the entry speed from the requested skid distance and vehicle physics. */
    initialSpeedMps?: number;
    /** Fraction of the predicted stop duration spent fading in; 0.5 fades over its first half. */
    fadeFraction?: number;
  };
  /** The handbrake is engaged from the first simulation step. */
  handbrake?: { steer?: number };
};
export type PlayerEntryResult = 'completed' | 'interrupted' | 'unavailable';
export type BrowserSessionHandle = {
  /** Explicitly opt in to page interactions, sound, and driving keys. Idempotent. */
  startPlaying: () => void;
  readonly hasStarted: boolean;
  /** Configure and enter/exit slow motion; omitted options retain the current configuration. */
  setSlowMo: (active: boolean, options?: Partial<SlowMoOptions>) => void;
  setLighting: (options: Partial<VehicleLightingOptions>) => void;
  getLighting: () => VehicleLightingOptions;
  toggleLight: (light: VehicleLightToggle) => void;
  /** Start the parked engine from a user gesture, such as unmuting. */
  startAudio: () => void;
  getVehicle: (id?: string) => VehicleEntity | null;
  getCarAnchor: () => CarAnchor | null;
  getPresetId: () => string | null;
  setPreset: (preset: VehiclePreset) => void;
  getPose: () => { xPx: number; yPx: number; angleRad: number } | null;
  getPathView: () => {
    pose: { xPx: number; yPx: number; angleRad: number };
    pixelsPerMeter: number;
    sceneScroll: Vec2;
  } | null;
  /** Fade renderer effects only. Use reset to restore the authored playground. */
  clearEffects: () => void;
  getPlayground: () => PagePlayground | null;
  /** Restore scene objects/interactions in place and emit joyride:reset at the root. */
  reset: () => void;
  getDistance: () => DistanceReadout;
  resetDistance: () => void;
  cycleDistanceDpi: () => DistanceReadout;
  addLiquid: (source: LiquidSource, options: PageLiquidOptions) => boolean;
  ejectLiquid: (source?: LiquidSource, color?: LiquidColorInput) => void;
  resetTo: (pose: { xPx: number; yPx: number; angleRad?: number }) => boolean;
  /** Reposition a stopped display car without clearing the playground or its effects. */
  parkAt: (pose: { xPx: number; yPx: number; angleRad: number }) => boolean;
  /** Place an already-moving car and drive it into a natural handbrake stop. Driver input interrupts it. */
  enterAt: (options: PlayerEntryOptions) => Promise<PlayerEntryResult>;
  /** Reusable same-page scene checkpoint. Call dispose() when finished with it. */
  saveState: () => GameCheckpoint | null;
  restoreState: (checkpoint: GameCheckpoint) => boolean;
};
export type CarAnchor = { x: number; y: number; width: number; height: number };
export type BrowserState = GameState;
export type BrowserSessionOptions = CoreOptionsPatch & {
  mode?: VehicleMode;
  readonly initialMode?: VehicleMode;
  readonly overlay?: boolean;
  onLightingChange?: (options: VehicleLightingOptions) => void;
  preset?: VehiclePreset;
  showVehicle?: boolean;
  paused?: boolean;
  audioEnabled?: boolean;
  readonly audioEngine?: EngineAudio;
  readonly spawnTarget?: ElementSource;
  readonly initialPuddles?: readonly {
    kind: LiquidKind;
    target: ElementSource;
    amount: number;
    color?: LiquidColor;
  }[];
  readonly initialGroundMarks?: readonly TirePaintMark[];
  readonly initialArrivalPending?: boolean;
  screenShakeProfiles?: ScreenShakeProfileOverrides;
  automatedInput?: Controls | null;
  bindings?: readonly { target: string; spec: ObjectPatch }[];
  readonly definitions?: PlaygroundDefinitions;
  readonly playground?: PlaygroundRegistry;
  onReady?: (world: GameWorld, registry: PlaygroundRegistry) => void;
  foregroundSelector?: string;
  destructibleBurnSeconds?: number;
  readonly initialAngle?: number;
  canPlaceManually?: boolean;
  onStateChange?: (state: BrowserState) => void;
  onExit?: () => void;
  onToggleMute?: () => void;
  onAudioInteraction?: () => void;
  onDriveInput?: () => void;
  onStartRequest?: () => void;
  onPlayStart?: () => void;
  onCarClick?: (anchor: CarAnchor) => void;
};
export type BrowserPresentation = {
  toolbar?: () => HTMLElement | null;
  cameraFrame?: () => { x: number; y: number; width: number; height: number } | null;
};

/** Resource identity and initial fixtures are fixed for a session's lifetime. */
export type BrowserSessionUpdate = Partial<
  Omit<BrowserSessionOptions, (typeof sessionMountFields)[number]>
>;

export { sessionMountFields } from './session/session-option-policy';
