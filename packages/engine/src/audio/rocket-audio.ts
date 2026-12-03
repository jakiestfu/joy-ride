import { clampVolume } from './proximity';
import { SampleShot } from './sample-audio';
import { FlamethrowerAudio } from './flamethrower-audio';
import { audioMixDb, gainFromDb } from './audio-mix';

/** Shared explosion recording for launch and blast, with synthesized exhaust in flight. */
export class RocketAudio {
  private readonly output: GainNode;
  private readonly launch: SampleShot;
  private readonly explosion: SampleShot;
  private readonly flight: FlamethrowerAudio;
  private readonly flightGain: GainNode;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(
    private context: AudioContext,
    masterVolume = 1,
  ) {
    this.output = context.createGain();
    this.output.gain.value = clampVolume(masterVolume);
    this.output.connect(context.destination);
    this.launch = new SampleShot(
      context,
      this.output,
      'explosion',
      gainFromDb(audioMixDb.rocketLaunch),
    );
    this.explosion = new SampleShot(
      context,
      this.output,
      'explosion',
      gainFromDb(audioMixDb.rocketExplosion),
    );
    this.ready = Promise.all([this.launch.loadComplete, this.explosion.loadComplete]).then(
      () => {},
    );
    this.flightGain = context.createGain();
    this.flightGain.gain.value = 0;
    this.flightGain.connect(this.output);
    this.flight = new FlamethrowerAudio(context, this.flightGain);
  }

  setMasterVolume(volume: number) {
    this.output.gain.setTargetAtTime(clampVolume(volume), this.context.currentTime, 0.055);
  }
  playLaunch(proximity: number) {
    if (!this.disposed) this.launch.play(clampVolume(proximity), 2 ** (7 / 12));
  }
  playExplosion(proximity: number) {
    if (!this.disposed) this.explosion.play(clampVolume(proximity));
  }
  setFlightProximity(proximity: number) {
    if (this.disposed) return;
    const level = clampVolume(proximity);
    this.flight.setPressed(level > 0.015);
    this.flightGain.gain.setTargetAtTime(
      level * gainFromDb(audioMixDb.rocketFlight),
      this.context.currentTime,
      0.055,
    );
  }
  silence() {
    this.launch.silence();
    this.explosion.silence();
    this.flight.silence();
    this.flightGain.gain.setValueAtTime(0, this.context.currentTime);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.silence();
    this.launch.dispose();
    this.explosion.dispose();
    this.flight.dispose();
    this.flightGain.disconnect();
    this.output.disconnect();
  }
}
