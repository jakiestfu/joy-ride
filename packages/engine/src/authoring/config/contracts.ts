import type { DebrisOptions } from '../../effects/debris';
import type { DefineLiquidOptions, LiquidColorInput } from '../../physics/liquid/liquid-config';
import type { VehiclePreset } from '../../vehicle/presets';
import type { VehicleSlots, VehicleSlot, SlotNumber } from '../../vehicle/slots';
export type {
  SlotNumber,
  SlotActivation,
  LiquidSlot,
  ToolSlot,
  VehicleSlot,
  VehicleSlots,
} from '../../vehicle/slots';

export type Capability<T extends object> = boolean | T;
export type Appearance = 'auto' | 'light' | 'dark';
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type BreakableOptions = { health?: number };
export type BurnableOptions = {
  burnSeconds?: number;
  ignitionSeconds?: number;
  spreadSeconds?: number;
};
export type CombustibleOptions = { health?: number; burnSeconds?: number; blastRadiusPx?: number };
export type CrushableOptions = {
  scale?: number;
  opacity?: number;
  /** Applied once on crush; engine-added tokens are removed on reset/disposal. */
  crushedClass?: string;
  /** Optional paint pigment released beneath the crushed object, sized from its bounds. */
  crushedPaintColor?: LiquidColorInput;
};
export type LiquidElementOptions = {
  kind: string;
  color?: LiquidColorInput | 'auto';
  distanceM?: number;
  opacity?: number;
  deformation?: number;
};
export type TriggerPreset = 'click' | 'check' | 'toggle' | 'pickup' | 'parking';
export type TriggerPhase = 'idle' | 'entered' | 'dwelling' | 'success';
export type TriggerOptions = {
  preset?: TriggerPreset;
  when?: 'enter' | 'stop';
  dwellSeconds?: number;
  maxSpeedMps?: number;
  action?: 'event' | 'click' | 'check' | 'uncheck' | 'toggle';
  event?: string;
  repeat?: 'visit' | 'vehicle' | 'scene';
  vehicles?: 'player' | 'all';
  target?: string;
  consume?: boolean;
  exitMarginPx?: number;
  containment?: 'overlap' | 'center' | 'full';
  requireExit?: boolean;
  suspended?: boolean;
  reveal?: 'departed';
  /** Optional space-separated classes, managed only while this trigger owns them. */
  enteredClass?: string;
  dwellingClass?: string;
  successClass?: string;
};
export type TriggerSpec = boolean | TriggerPreset | TriggerOptions;
export type HudField = 'fps' | 'speed' | 'rpm' | 'gear' | 'health' | 'points';
export type HudSpec =
  | { field: 'speed'; unit?: 'mph' | 'kmh' | 'mps'; precision?: number }
  | { field: Exclude<HudField, 'speed'>; unit?: never; precision?: number };

type SharedSpec = {
  id?: string;
  enabled?: boolean;
  debris?: Capability<DebrisOptions>;
  trigger?: TriggerSpec;
  meta?: Record<string, JsonValue>;
};
type OrdinarySpec = SharedSpec & {
  object?: string;
  vehicle?: never;
  liquid?: LiquidElementOptions | false;
  pushable?: boolean;
  /** Optional score and floating feedback on destruction, pickup collection, or a qualified stop. */
  points?: number;
  /** Refractive vehicle shimmer when a pickup is collected. */
  pickupEffectColor?: LiquidColorInput;
};
type Enabled<T extends object> = true | T;
type DamageSpec =
  | {
      combustible: Enabled<CombustibleOptions>;
      breakable?: false;
      burnable?: Capability<BurnableOptions>;
    }
  | {
      combustible?: false;
      breakable?: Capability<BreakableOptions>;
      burnable?: Capability<BurnableOptions>;
    };
type TransformationSpec =
  | { crushable: Enabled<CrushableOptions>; breakable?: false; solid?: false }
  | { crushable?: false; solid?: boolean; breakable?: Capability<BreakableOptions> };
/** Composition is checked again at runtime after layers are merged. */
type PresentationSpec =
  | { hud: HudSpec; breakable?: false; burnable?: false; pushable?: false; liquid?: never }
  | {
      hud?: false;
      breakable?: Capability<BreakableOptions>;
      burnable?: Capability<BurnableOptions>;
      pushable?: boolean;
    };
export type ObjectSpec = OrdinarySpec & DamageSpec & TransformationSpec & PresentationSpec;
/** Vehicles have an explicit JS lifetime, independent of DOM object bindings. */
export type VehicleConfiguration = {
  id?: string;
  vehicle: string;
  appearance?: Appearance;
  slots?: VehicleSlots;
};
export type PlayerConfiguration = Pick<VehicleConfiguration, 'vehicle' | 'appearance' | 'slots'>;
/** An omitted action edits the current action; a supplied action is a complete replacement. */
export type VehicleSlotPatch =
  | false
  | VehicleSlot
  | {
      action?: never;
      activation?: 'tap' | 'hold';
      liquid?: string;
      rate?: number;
      amount?: number;
    };
export type VehicleSlotsPatch = Partial<Record<SlotNumber, VehicleSlotPatch>>;
export type VehiclePatch = Omit<Partial<VehicleConfiguration>, 'slots'> & {
  slots?: VehicleSlotsPatch;
};
export type DeepReadonly<T> = JsonValue extends T
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly unknown[]
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T extends object
        ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
        : T;
/** Layers may omit context supplied by a recipe or a lower layer. Full validation follows composition. */
export type ObjectPatch = ObjectSpec extends infer Spec
  ? Spec extends object
    ? {
        [Key in keyof Spec]?: Key extends 'hud'
          ? Partial<Exclude<Spec[Key], undefined>>
          : Spec[Key];
      }
    : never
  : never;
export type RouteStop =
  string | { target: string; when?: 'enter' | 'stop'; dwellSeconds?: number; maxSpeedMps?: number };
export type RouteSpec = {
  order?: 'ordered' | 'any';
  stops: readonly RouteStop[];
  progress?: 'vehicle' | 'scene';
  event?: string;
};
export type ObjectiveType = 'collect' | 'crush' | 'break' | 'ignite' | 'score' | 'steps';
export type ObjectiveSpec =
  | {
      type: 'collect' | 'crush' | 'break' | 'ignite';
      count: number;
      /** Optional stable object IDs; omitted means any matching target. Each target counts once. */
      targets?: readonly string[];
      progress?: 'vehicle' | 'scene';
      event?: string;
    }
  | { type: 'score'; points: number; progress?: 'scene'; event?: string }
  | {
      steps: readonly RouteStop[];
      order?: 'ordered' | 'any';
      progress?: 'vehicle' | 'scene';
      event?: string;
    };
export type ObjectiveProgress = Readonly<{
  vehicleId: string;
  current: number;
  target: number;
  complete: boolean;
}>;
export type ObjectiveHandle = {
  readonly id: string;
  readonly state: readonly ObjectiveProgress[];
  reset(): void;
  dispose(): void;
};
export type ObjectiveEventDetail = Readonly<{
  objective: Readonly<{
    id: string;
    type: ObjectiveType;
    current: number;
    target: number;
    complete: boolean;
  }>;
  vehicle?: Readonly<{ id: string }>;
}>;
type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;
export type VehicleDefinition = DeepPartial<Omit<VehiclePreset, 'id'>> & {
  base: string;
  appearance?: Appearance;
  slots?: VehicleSlots;
};
export type LiquidDefinitionOptions = Omit<DefineLiquidOptions, 'base'> & { base: string };
export type PlaygroundDefinitions = {
  liquids?: Record<string, LiquidDefinitionOptions>;
  vehicles?: Record<string, VehicleDefinition>;
  objects?: Record<string, ObjectSpec>;
  routes?: Record<string, RouteSpec>;
  objectives?: Record<string, ObjectiveSpec>;
};
