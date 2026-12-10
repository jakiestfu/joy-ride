import type { SlowMoOptions } from '@joy-ride/engine/engine';
import type { LiquidKind, LiquidColorInput } from '@joy-ride/engine/physics';
import type { Controls } from '@joy-ride/engine/simulation';
import type { ObjectPatch } from '@joy-ride/engine/playground';

/** Serializable recipes. Coordinates are CSS pixels, angles are degrees, speeds are m/s. */
export type SceneCommand = {
  atMs: number;
  input?: Partial<Controls>;
  effect?: 'oil';
  slowMo?: { active: boolean; options?: Partial<SlowMoOptions> };
};
export type SceneTarget = {
  kind: 'text' | 'wall' | 'button' | 'paint' | 'image';
  background?: string;
  textColor?: string;
  borderRadius?: number;
  src?: string;
  crushedSrc?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize?: number;
  object: ObjectPatch;
};
export type RecordingScene = {
  name: string;
  description: string;
  group: 'arrival' | 'weapons' | 'features';
  liquids?: readonly {
    x: number;
    y: number;
    kind: LiquidKind;
    amount: number;
    color?: LiquidColorInput;
  }[];
  expect?: Partial<
    Record<
      | 'paintMarks'
      | 'paintColors'
      | 'burnoutSteps'
      | 'chargedSteps'
      | 'boostSteps'
      | 'slowMoSteps'
      | 'movedPieces'
      | 'detachedPieces'
      | 'crushes'
      | 'liquidBytes',
      number
    >
  >;
  viewport: { width: number; height: number };
  atMs: number;
  durationMs: number;
  spawn: { x: number; y: number; angleDeg: number; speedMps?: number; spin?: number };
  targets: readonly SceneTarget[];
  commands: readonly SceneCommand[];
};

export function weaponScene(
  recipe: Pick<RecordingScene, 'name' | 'description' | 'commands'> &
    Partial<Omit<RecordingScene, 'name' | 'description' | 'commands' | 'group'>>,
): RecordingScene {
  return {
    group: 'weapons',
    viewport: { width: 900, height: 480 },
    spawn: { x: 220, y: 240, angleDeg: 0 },
    targets: [],
    atMs: 1000,
    durationMs: 3000,
    ...recipe,
  };
}

/** Feature recipes share the same playback contract and stage defaults. */
export function featureScene(recipe: Parameters<typeof weaponScene>[0]): RecordingScene {
  return { ...weaponScene(recipe), group: 'features' };
}

/** Held actions always release explicitly; other inputs continue until changed. */
export function hold(
  action: 'machineGun' | 'flamethrower' | 'rocket' | 'ghost' | 'boost',
  fromMs: number,
  untilMs: number,
): SceneCommand[] {
  return [
    { atMs: fromMs, input: { [action]: true } },
    { atMs: untilMs, input: { [action]: false } },
  ];
}

export function textTarget(text: string, object: ObjectPatch): SceneTarget {
  return { kind: 'text', text, x: 475, y: 165, width: 365, height: 150, fontSize: 112, object };
}

/** Stable ordering makes simultaneous commands composable and output-rate independent. */
export class SceneTimeline {
  private index = 0;
  private time = -Infinity;
  input: Controls = { throttle: 0, steer: 0, action: false };
  private readonly commands: readonly SceneCommand[];
  constructor(commands: readonly SceneCommand[]) {
    for (const command of commands)
      if (!Number.isFinite(command.atMs) || command.atMs < 0)
        throw new RangeError('Scene command times must be finite and nonnegative.');
    this.commands = [...commands].sort((a, b) => a.atMs - b.atMs);
  }
  advanceTo(
    timeMs: number,
    effect: (kind: 'oil') => void = () => {},
    apply: (command: SceneCommand) => void = () => {},
  ) {
    if (!Number.isFinite(timeMs) || timeMs < this.time)
      throw new RangeError('Scene time must move forward. Reset before seeking backwards.');
    this.time = timeMs;
    while (this.index < this.commands.length && this.commands[this.index].atMs <= timeMs) {
      const command = this.commands[this.index++];
      if (command.input) this.input = { ...this.input, ...command.input };
      if (command.effect) effect(command.effect);
      apply(command);
    }
    return this.input;
  }
  reset() {
    this.index = 0;
    this.time = -Infinity;
    this.input = { throttle: 0, steer: 0, action: false };
  }
}
