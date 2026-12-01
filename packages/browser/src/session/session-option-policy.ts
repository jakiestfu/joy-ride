import { defaultDriveSettings, type DriveSettings } from '@joy-ride/engine/playground';
import { vehiclePresets } from '@joy-ride/engine/vehicles';
import type { BrowserSessionOptions } from '../contracts';

type FieldPolicy<Field> = { readonly phase: 'mount' | 'live'; readonly default?: Field };

/** Every browser option declares its session lifetime; static defaults live beside that decision. */
const coreOptionPolicy = Object.fromEntries(
  Object.entries(defaultDriveSettings).map(([key, value]) => [
    key,
    { phase: 'live', default: value },
  ]),
) as { [Key in keyof DriveSettings]-?: { phase: 'live'; default: DriveSettings[Key] } };

export const sessionOptionPolicy = {
  ...coreOptionPolicy,
  overlay: { phase: 'mount', default: false },
  playground: { phase: 'mount' },
  definitions: { phase: 'mount' },
  audioEngine: { phase: 'mount' },
  initialMode: { phase: 'mount', default: 'car' },
  initialAngle: { phase: 'mount' },
  spawnTarget: { phase: 'mount' },
  initialPuddles: { phase: 'mount' },
  initialGroundMarks: { phase: 'mount' },
  introDriveIn: { phase: 'mount', default: false },
  initialArrivalPending: { phase: 'mount', default: false },
  mode: { phase: 'live' },
  onLightingChange: { phase: 'live' },
  preset: { phase: 'live', default: vehiclePresets.porsche911997 },
  showVehicle: { phase: 'live', default: true },
  paused: { phase: 'live', default: false },
  audioEnabled: { phase: 'live', default: true },
  screenShakeProfiles: { phase: 'live' },
  automatedInput: { phase: 'live', default: null },
  bindings: { phase: 'live' },
  onReady: { phase: 'live' },
  foregroundSelector: { phase: 'live' },
  destructibleBurnSeconds: { phase: 'live' },
  canPlaceManually: { phase: 'live', default: true },
  onStateChange: { phase: 'live' },
  onExit: { phase: 'live' },
  onToggleMute: { phase: 'live' },
  onAudioInteraction: { phase: 'live' },
  onDriveInput: { phase: 'live' },
  onStartRequest: { phase: 'live' },
  onCarClick: { phase: 'live' },
} as const satisfies {
  [Key in keyof BrowserSessionOptions]-?: FieldPolicy<BrowserSessionOptions[Key]>;
};

type DefaultKey = {
  [Key in keyof typeof sessionOptionPolicy]: (typeof sessionOptionPolicy)[Key] extends {
    readonly default: unknown;
  }
    ? Key
    : never;
}[keyof typeof sessionOptionPolicy];
type MountKey = {
  [
    Key in keyof typeof sessionOptionPolicy
  ]: (typeof sessionOptionPolicy)[Key]['phase'] extends 'mount' ? Key : never;
}[keyof typeof sessionOptionPolicy];

export const sessionOptionDefaults = Object.freeze(
  Object.fromEntries(
    Object.entries(sessionOptionPolicy)
      .filter(([, policy]) => 'default' in policy)
      .map(([key, policy]) => [key, 'default' in policy ? policy.default : undefined]),
  ) as { readonly [Key in DefaultKey]: (typeof sessionOptionPolicy)[Key]['default'] },
);

export const sessionMountFields = Object.freeze(
  Object.entries(sessionOptionPolicy)
    .filter(([, policy]) => policy.phase === 'mount')
    .map(([key]) => key) as MountKey[],
);
