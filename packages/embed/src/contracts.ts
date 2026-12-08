import type { DebrisOptions } from '@joy-ride/engine/debris';
import type { PageDebrisTarget, PageDebrisHandle } from '@joy-ride/browser';
import type { VehicleHandle, VehicleSpawnOptions } from '@joy-ride/browser';
import type { EngagementStopDetail } from '@joy-ride/browser';
import type { PersistOptions } from '@joy-ride/browser';
import type { ObjectEventDetail, ObjectEventName } from '@joy-ride/browser';
import type {
  BrowserSessionOptions,
  PageTarget,
  PlayerEntryOptions,
  PlayerEntryResult,
} from '@joy-ride/browser';
import { type CarAnchor } from '@joy-ride/browser';
import { type SlowMoOptions } from '@joy-ride/engine/engine';
import { type LiquidColorInput } from '@joy-ride/engine/physics';
import {
  type DeepReadonly,
  type ObjectPatch,
  type PlayerConfiguration,
  type PlaygroundBinding,
  type PlaygroundConfiguration,
  type PlaygroundDefinitions,
  type PlaygroundDiagnostic,
  type PlaygroundObject,
  type PlaygroundRouteHandle,
  type PlaygroundTarget,
  type PlaygroundTriggerDetail,
  type RouteSpec,
  type ObjectiveSpec,
  type ObjectiveHandle,
  type ObjectiveEventDetail,
  type RuntimeOptions,
  type RuntimeOptionsPatch,
} from '@joy-ride/engine/playground';
export type MountHostOptions = Pick<
  BrowserSessionOptions,
  'foregroundSelector' | 'screenShakeProfiles' | 'canPlaceManually'
> & {
  shadowDom?: boolean;
};
export type MountOptions = RuntimeOptionsPatch &
  Pick<BrowserSessionOptions, 'bindings'> & {
    /** Audio folder name in the bundled audio library; missing effects use default. */
    audioSet?: string;
    /** Save and restore the chosen vehicle and user-controlled audio volume per origin. Both default to true. */
    persist?: PersistOptions;
    definitions?: DeepReadonly<PlaygroundDefinitions>;
    player?: PlayerConfiguration;
    /** Initial player entrance; overrides a data-jr-entry marker. */
    entry?: PlayerEntryOptions;
    routes?: Readonly<Record<string, RouteSpec>>;
    objectives?: Readonly<Record<string, ObjectiveSpec>>;
    host?: MountHostOptions;
  };
/** Mount accepts every field; only portable fields appear in exported authoring. */
export const mountOptionPolicy = {
  audioSet: 'portable',
  persist: 'portable',
  definitions: 'portable',
  bindings: 'portable',
  player: 'portable',
  game: 'portable',
  dialog: 'portable',
  entry: 'portable',
  routes: 'portable',
  objectives: 'portable',
  host: 'host',
} as const satisfies Record<keyof MountOptions, 'portable' | 'host'>;
export const mountOptionNames = Object.keys(mountOptionPolicy);
export const mountHostFields = Object.entries(mountOptionPolicy)
  .filter(([, policy]) => policy === 'host')
  .map(([key]) => key) as readonly (keyof MountOptions)[];
export function validateMountHost(input: unknown): asserts input is MountHostOptions {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new TypeError('host must be an object');
  const host = input as Record<string, unknown>;
  const allowed = new Set([
    'foregroundSelector',
    'screenShakeProfiles',
    'canPlaceManually',
    'shadowDom',
  ]);
  for (const key of Object.keys(host))
    if (!allowed.has(key)) throw new TypeError(`Unknown host field: ${key}`);
  if (host.foregroundSelector !== undefined && typeof host.foregroundSelector !== 'string')
    throw new TypeError('host.foregroundSelector must be a selector');
  for (const key of ['canPlaceManually', 'shadowDom'])
    if (host[key] !== undefined && typeof host[key] !== 'boolean')
      throw new TypeError(`host.${key} must be boolean`);
  if (
    host.screenShakeProfiles !== undefined &&
    (!host.screenShakeProfiles ||
      typeof host.screenShakeProfiles !== 'object' ||
      Array.isArray(host.screenShakeProfiles))
  )
    throw new TypeError('host.screenShakeProfiles must be an object');
}
type ObjectEvents = { [Name in ObjectEventName as `object:${Name}`]: ObjectEventDetail };
type RouteEventDetail = {
  readonly route: {
    readonly id: string;
    readonly completed: number;
    readonly total: number;
    readonly complete: boolean;
  };
  readonly vehicle?: { readonly id: string };
};
export interface PlaygroundEventMap extends ObjectEvents {
  reset: null;
  'engagement:start': null;
  'engagement:stop': EngagementStopDetail;
  'trigger:enter': DeepReadonly<PlaygroundTriggerDetail>;
  'trigger:leave': DeepReadonly<PlaygroundTriggerDetail>;
  'trigger:qualify': DeepReadonly<PlaygroundTriggerDetail>;
  'trigger:change': DeepReadonly<PlaygroundTriggerDetail>;
  'trigger:stop': DeepReadonly<PlaygroundTriggerDetail>;
  diagnostic: PlaygroundDiagnostic;
  'state:change': PlaygroundState;
  'vehicle:change': { vehicle: VehicleHandle['state'] };
  dispose: undefined;
  'route:progress': RouteEventDetail;
  'route:complete': RouteEventDetail;
  'objective:progress': ObjectiveEventDetail;
  'objective:complete': ObjectiveEventDetail;
}
export type PlaygroundState = DeepReadonly<{
  playerId: string | null;
  focusVehicleId: string | null;
  player: VehicleHandle['state'] | null;
  points: number;
}>;
export type RideController = {
  readonly ready: Promise<RideController>;
  dispose: () => void;
  bind: (target: PlaygroundTarget, spec: ObjectPatch) => PlaygroundBinding;
  inspect: (target: Element) => PlaygroundObject | null;
  inspectById: (id: string) => PlaygroundObject | null;
  on: <Name extends keyof PlaygroundEventMap>(
    event: Name,
    listener: (detail: PlaygroundEventMap[Name]) => void,
  ) => () => void;
  spawnVehicle: (options: VehicleSpawnOptions) => VehicleHandle;
  debris: (target: PageDebrisTarget, options?: DebrisOptions) => PageDebrisHandle;
  pour: (
    liquid: string,
    options: { at: PageTarget; amount?: number; color?: LiquidColorInput },
  ) => void;
  route: (id: string, options: RouteSpec) => PlaygroundRouteHandle;
  objective: (id: string, options: ObjectiveSpec) => ObjectiveHandle;
  reset: () => void;
  updateSettings: (patch: RuntimeOptionsPatch) => void;
  readonly settings: DeepReadonly<RuntimeOptions>;
  readonly state: PlaygroundState | null;
  readonly player: VehicleHandle | null;
  exportConfiguration: () => PlaygroundConfiguration;
  openConfigure: () => boolean;
  startAudio: () => Promise<void>;
  setSlowMo: (active: boolean, options?: Partial<SlowMoOptions>) => Promise<void>;
  getCarAnchor: () => CarAnchor | null;
  enterAt: (options: PlayerEntryOptions) => Promise<PlayerEntryResult>;
  getVehicle: (id: string) => VehicleHandle | null;
};
