/** Every effect is a file in audio/default; additional sets may replace any subset. */
const audioFiles = import.meta.glob('../assets/audio/*/*.mp3', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export const soundIds = [
  'collision-soft',
  'collision-medium',
  'collision-hard',
  'crush',
  'burning-fire',
  'tire-screech',
  'machine-gun',
  'bullet-ricochet-1',
  'bullet-ricochet-2',
  'bullet-ricochet-3',
  'rocket-launch',
  'rocket-explosion',
  'combustible-explosion',
  'electric-charge',
  'electric-bolt',
  'ghost-mode',
  'attractor',
  'flamethrower',
  'boost',
] as const;
export type SoundId = (typeof soundIds)[number];
export const audioSetNames = [
  'default',
  ...new Set(
    Object.keys(audioFiles)
      .map((path) => path.split('/').at(-2)!)
      .filter((set) => set !== 'default'),
  ),
];

const filePath = (set: string, id: SoundId) => `../assets/audio/${set}/${id}.mp3`;
const defaultFiles = Object.fromEntries(
  soundIds.map((id) => [id, audioFiles[filePath('default', id)]]),
) as Record<SoundId, string>;
for (const id of soundIds) {
  if (!defaultFiles[id]) throw new Error(`Missing default audio file: ${id}`);
}

/** The default file for each named effect; retained for diagnostics and the sound lab. */
export const soundCatalog = Object.fromEntries(
  soundIds.map((id) => [id, { kind: 'recording' as const, url: defaultFiles[id] }]),
) as Record<SoundId, { kind: 'recording'; url: string }>;

export function resolveSoundUrl(id: SoundId, audioSet = 'default'): string {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(audioSet))
    throw new TypeError(`Invalid audio set name: ${audioSet}`);
  return audioFiles[filePath(audioSet, id)] ?? defaultFiles[id];
}

async function readBytes(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const binary = atob(url.slice(url.indexOf(',') + 1));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0)).buffer;
  }
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Audio asset HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** Context-owned decoded buffers. Voices own playback; this bank owns preparation. */
export class SoundBank {
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private readonly abort = new AbortController();
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    readonly audioSet = 'default',
  ) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(audioSet))
      throw new TypeError(`Invalid audio set name: ${audioSet}`);
  }

  /** A missing optional set file resolves to default without a failing request. */
  async initialize() {
    return Promise.allSettled(soundIds.map((id) => this.load(id)));
  }

  load(id: SoundId): Promise<AudioBuffer> {
    return this.prepare(id, () => this.decode(resolveSoundUrl(id, this.audioSet)));
  }

  /** Also accepts a custom recording URI through the same decoding/cache path. */
  loadUri(uri: string) {
    return this.prepare(uri, () => this.decode(uri));
  }

  private async decode(uri: string) {
    const bytes = await readBytes(uri, this.abort.signal);
    this.assertLive();
    return this.context.decodeAudioData(bytes);
  }

  private prepare(key: string, build: () => Promise<AudioBuffer>) {
    if (this.disposed) return Promise.reject(new Error('Sound bank is disposed.'));
    const cached = this.buffers.get(key);
    if (cached) return cached;
    const pending = build()
      .then((buffer) => {
        this.assertLive();
        return buffer;
      })
      .catch((error) => {
        this.buffers.delete(key);
        throw error;
      });
    this.buffers.set(key, pending);
    return pending;
  }

  private assertLive() {
    this.abort.signal.throwIfAborted();
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.buffers.clear();
  }
}

const banks = new WeakMap<AudioContext, SoundBank>();
export function soundBank(context: AudioContext, audioSet?: string) {
  let bank = banks.get(context);
  if (!bank) {
    bank = new SoundBank(context, audioSet);
    banks.set(context, bank);
  } else if (audioSet !== undefined && bank.audioSet !== audioSet) {
    throw new Error(`Audio context already uses set ${bank.audioSet}; requested ${audioSet}`);
  }
  return bank;
}
export function disposeSoundBank(context: AudioContext) {
  banks.get(context)?.dispose();
  banks.delete(context);
}
export function loadSound(context: AudioContext, idOrUri: string) {
  const bank = soundBank(context);
  return Object.hasOwn(soundCatalog, idOrUri)
    ? bank.load(idOrUri as SoundId)
    : bank.loadUri(idOrUri);
}
