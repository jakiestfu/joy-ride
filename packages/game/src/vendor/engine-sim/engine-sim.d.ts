/** Type boundary for the pinned upstream JavaScript engine. */
export class EngineSim {
  timeScale: number;
  constructor(context?: AudioContext | null, options?: {
    engine?: string;
    vehicle?: string;
    turbo?: boolean;
    volume?: number;
  });
  readonly ctx: AudioContext;
  readonly physics: { ww: number; r: number; rpm: number; gear: number;
    engine: { idleRpm: number; redlineRpm: number }; launchFlareRpm: number };
  start(): Promise<void>;
  stop(): void;
  dispose(): void;
  setThrottle(value: number): void;
  setBrake(value: number): void;
  setClutch(value: number): void;
  setClutchOverride(engagement: number | null): void;
  setEngineType(id: string): boolean;
  setVehicle(id: string): boolean;
  setTurbo(enabled: boolean): boolean;
  setVolume(value: number, fadeSeconds?: number): void;
  connect(node: AudioNode): this;
  update(seconds: number): this;
  takePops(): { time: number; amp: number }[];
}
