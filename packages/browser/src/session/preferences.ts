/** Preferences are scoped to the page's origin, as with all localStorage data. */
export const preferenceStorageKey = 'joy-ride:preferences:v1';

export type PersistOptions = { vehicle?: boolean; audio?: boolean };
export type ResolvedPersistOptions = { vehicle: boolean; audio: boolean };
export type AudioPreference = { masterVolume: number; lastAudibleVolume: number };
export type RidePreferences = { vehicle?: string; audio?: AudioPreference };

export function resolvePersistOptions(input?: PersistOptions): ResolvedPersistOptions {
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input)))
    throw new TypeError('persist must be an object');
  for (const [key, value] of Object.entries(input ?? {})) {
    if (key !== 'vehicle' && key !== 'audio') throw new TypeError(`Unknown persist field: ${key}`);
    if (typeof value !== 'boolean') throw new TypeError(`persist.${key} must be boolean`);
  }
  return { vehicle: input?.vehicle ?? true, audio: input?.audio ?? true };
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function volume(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function readRidePreferences(source = storage()): RidePreferences {
  try {
    const data = source?.getItem(preferenceStorageKey);
    if (!data) return {};
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const audio = record.audio as Record<string, unknown> | undefined;
    return {
      ...(typeof record.vehicle === 'string' && record.vehicle.length
        ? { vehicle: record.vehicle }
        : {}),
      ...(audio &&
      typeof audio === 'object' &&
      !Array.isArray(audio) &&
      volume(audio.masterVolume) &&
      volume(audio.lastAudibleVolume) &&
      audio.lastAudibleVolume > 0
        ? {
            audio: {
              masterVolume: audio.masterVolume,
              lastAudibleVolume: audio.lastAudibleVolume,
            },
          }
        : {}),
    };
  } catch {
    return {};
  }
}

function write(changes: RidePreferences, target = storage()) {
  try {
    target?.setItem(
      preferenceStorageKey,
      JSON.stringify({ ...readRidePreferences(target), ...changes }),
    );
  } catch {
    // Private browsing and restricted storage must never prevent a ride.
  }
}

export function saveVehiclePreference(vehicle: string, target?: Storage): void {
  if (vehicle) write({ vehicle }, target);
}

export function saveAudioPreference(audio: AudioPreference, target?: Storage): void {
  if (volume(audio.masterVolume) && volume(audio.lastAudibleVolume) && audio.lastAudibleVolume > 0)
    write({ audio }, target);
}
