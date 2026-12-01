import { timeScaled } from './time-scale';
import { soundBank } from './sound-bank';
import type { Simulation } from '../vehicle/simulation';
import { audioMixDb, gainFromDb } from './audio-mix';
import { tireAudioConfig, type TireAudioConfig } from './tire-audio-config';

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smoothstep = (value: number) => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};

// Measured in the decoded CC0 recording, excluding its attack and decaying tail.
// The 40 ms head/tail windows have ~0.48 normalized correlation at 48 kHz.
export const tireLoopRegion = { start: 0.981, end: 1.4505, crossfade: 0.04 } as const;

/** Bake one circular overlap; a buffer source can then loop without retriggers. */
export function createTireLoop(context: BaseAudioContext, recording: AudioBuffer): AudioBuffer {
  const { sampleRate } = recording;
  const start = Math.round(tireLoopRegion.start * sampleRate);
  const end = Math.round(tireLoopRegion.end * sampleRate);
  const overlap = Math.round(tireLoopRegion.crossfade * sampleRate);
  if (recording.length < end) throw new Error('Tire recording is shorter than its loop region.');
  const length = end - start - overlap;
  const buffer = context.createBuffer(recording.numberOfChannels, length, sampleRate);
  for (let channel = 0; channel < recording.numberOfChannels; channel++) {
    const input = recording.getChannelData(channel);
    const output = buffer.getChannelData(channel);
    let mean = 0;
    for (let i = start; i < end; i++) mean += input[i];
    mean /= end - start;
    let headPower = 0,
      tailPower = 0,
      product = 0;
    for (let i = 0; i < overlap; i++) {
      const head = input[start + i] - mean;
      const tail = input[end - overlap + i] - mean;
      headPower += head * head;
      tailPower += tail * tail;
      product += head * tail;
    }
    const correlation = clamp(product / Math.sqrt(headPower * tailPower || 1), 0, 1);
    // Begin AFTER the head window. The blended tail ends immediately before
    // this first sample, so the wrap is a consecutive pair of recorded samples.
    for (let i = 0; i < length - overlap; i++) output[i] = input[start + overlap + i] - mean;
    for (let i = 0; i < overlap; i++) {
      const angle = (i / (overlap - 1)) * Math.PI * 0.5;
      const a = Math.cos(angle);
      const b = Math.sin(angle);
      // Equal-power for noise, corrected for the correlated tonal component:
      // no artificial volume bump or dip through the overlap.
      const normalization = Math.sqrt(1 + 2 * correlation * a * b);
      output[length - overlap + i] =
        ((input[end - overlap + i] - mean) * a + (input[start + i] - mean) * b) / normalization;
    }
  }
  return buffer;
}

export type TireAudioContact = {
  skidding: boolean;
  slipMps: number;
  /** Ground speed at this contact patch, including body rotation. */
  speedMps: number;
  /** Wheel circumference speed, including driven spin and rear axle lock. */
  wheelSpeedMps: number;
  loadN: number;
  heat: number;
  grip: number;
};

/** Use the same contact state as the skid marks, including axle weight transfer. */
export function sampleTireAudioContacts(
  { car, body }: Pick<Simulation, 'car' | 'body'>,
  handbrake: boolean,
): TireAudioContact[] {
  return car.tires.map((tire, index) => {
    const velocity = body.velocityAt(body.world(tire.local));
    const heading = body.angle + tire.angle;
    const rollingSpeed = Math.abs(velocity.x * Math.cos(heading) + velocity.y * Math.sin(heading));
    const wheelSpeedMps = tire.spinning
      ? Math.abs(tire.wheelSurfaceSpeedMps) || rollingSpeed + tire.slipSpeedMps
      : handbrake && !tire.front
        ? rollingSpeed * 0.35
        : rollingSpeed;
    return {
      skidding: tire.skidding,
      slipMps: tire.slipSpeedMps,
      speedMps: Math.hypot(velocity.x, velocity.y),
      wheelSpeedMps,
      loadN:
        body.mass * 9.81 * (tire.front ? car.frontLoadFraction : 1 - car.frontLoadFraction) * 0.5,
      heat: tire.heat,
      grip: car.statusEffects.factor('grip', index),
    };
  });
}

type Voice = {
  index: number;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  level: number;
  travel: number;
  stopping: boolean;
};

/** Continuous, contact-driven screech. No repeated recording attacks or fades. */
export class TireAudio {
  readonly ready: Promise<void>;
  private readonly output: GainNode;
  private readonly highpass: BiquadFilterNode;
  private readonly voices = new Set<Voice>();
  private readonly config: TireAudioConfig;
  private clip: AudioBuffer | null = null;
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode = context.destination,
    config: Partial<TireAudioConfig> = {},
  ) {
    this.config = { ...tireAudioConfig, ...config };
    this.output = context.createGain();
    this.output.gain.value = gainFromDb(audioMixDb.tire);
    this.highpass = context.createBiquadFilter();
    this.highpass.type = 'highpass';
    this.highpass.frequency.value = 380;
    this.highpass.Q.value = 0.55;
    this.output.connect(this.highpass).connect(destination);
    this.ready = this.load();
  }

  private async load() {
    try {
      const clip = await soundBank(this.context).load('tire-screech');
      if (!this.disposed) this.clip = createTireLoop(this.context, clip);
    } catch (error) {
      if (!this.disposed) console.warn('Joy Ride tire sound could not load.', error);
    }
  }

  private startVoice(index: number, rate: number, frequency: number) {
    if (!this.clip) return null;
    const source = timeScaled(this.context.createBufferSource());
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.clip;
    source.loop = true;
    source.playbackRate.value = rate;
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    filter.Q.value = 0.55;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.output);
    const voice: Voice = {
      index,
      source,
      filter,
      gain,
      level: 0,
      travel: index * 0.37,
      stopping: false,
    };
    this.voices.add(voice);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
      this.voices.delete(voice);
      if (this.disposed && !this.voices.size) this.disconnect();
    };
    // Independent phases and slight contact-specific tuning prevent four copies
    // from reinforcing the same short pattern. Never restart during a held skid.
    source.start(this.context.currentTime, ((index * 0.271) % 1) * this.clip.duration);
    return voice;
  }

  update(seconds: number, contacts: readonly TireAudioContact[], massKg: number) {
    if (this.disposed) return;
    const now = this.context.currentTime;
    const dt = clamp(seconds, 0, 0.1);
    const massPitch = clamp(Math.pow(1200 / Math.max(200, massKg), 0.12), 0.86, 1.12);
    const active = [...this.voices].filter((voice) => !voice.stopping);
    for (let index = 0; index < Math.max(4, contacts.length); index++) {
      const contact = contacts[index];
      let voice = active.find((candidate) => candidate.index === index);
      const slipMps = Math.max(0, contact?.slipMps ?? 0);
      const slip = Math.sqrt(1 - Math.exp(-slipMps / 5));
      const speed = Math.sqrt(
        Math.max(0, contact?.speedMps ?? 0) / (12 + Math.max(0, contact?.speedMps ?? 0)),
      );
      const wheel = Math.max(0, contact?.wheelSpeedMps ?? 0);
      const heat = clamp(contact?.heat ?? 0);
      const load = Math.sqrt(clamp((contact?.loadN ?? 0) / 2943, 0, 2.5));
      const friction = Math.sqrt(clamp(contact?.grip ?? 1, 0, 1.3));
      const target = contact?.skidding
        ? 0.38 *
          smoothstep((slipMps - 0.7) / 1.1) *
          slip *
          (0.42 + speed * 0.58) *
          load *
          friction *
          (0.72 + heat * 0.28)
        : 0;
      const physicsRate = 0.8 + slip * 0.3 + Math.tanh(wheel / 28) * 0.16 - heat * 0.045;
      // Transpose the whole sound, then expand the physics response around
      // native pitch. Keep vehicle/wheel tuning and subtle texture independent.
      const rate =
        2 ** (this.config.pitchShiftSemitones / 12) *
        physicsRate ** this.config.pitchDynamics *
        massPitch *
        (1 + (index - 1.5) * 0.009);
      const frequency = Math.min(
        this.context.sampleRate * 0.45,
        2200 + slip * 2400 + speed * 1500 - heat * 550,
      );
      if (!voice && target > 0.004) voice = this.startVoice(index, rate, frequency) ?? undefined;
      if (!voice) continue;
      // Texture follows distance scrubbed across the road, rather than an
      // obvious timer/LFO cycle. Motionless, non-spinning tires remain silent.
      voice.travel += (wheel + slipMps) * dt;
      const texture =
        Math.sin(voice.travel * 3.7 + index) * 0.6 + Math.sin(voice.travel * 7.13) * 0.4;
      const level = target * (1 + texture * 0.035);
      const response = level > voice.level ? 0.055 : 0.14;
      voice.level += (level - voice.level) * (1 - Math.exp(-dt / response));
      voice.gain.gain.setTargetAtTime(level, now, response);
      voice.source.playbackRate.setTargetAtTime(rate * (1 + texture * 0.008), now, 0.09);
      voice.filter.frequency.setTargetAtTime(frequency, now, 0.11);
      if (target === 0 && voice.level < 0.0005) this.releaseVoice(voice);
    }
  }

  private releaseVoice(voice: Voice) {
    if (voice.stopping) return;
    voice.stopping = true;
    voice.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.008);
    voice.source.stop(this.context.currentTime + 0.06);
  }

  silence() {
    for (const voice of this.voices) this.releaseVoice(voice);
  }

  private disconnect() {
    this.output.disconnect();
    this.highpass.disconnect();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clip = null;
    this.silence();
    if (!this.voices.size) this.disconnect();
  }
}
