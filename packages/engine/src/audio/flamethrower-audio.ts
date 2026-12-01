import { SampleLoop } from './sample-audio';
import { audioMixDb, gainFromDb } from './audio-mix';

/** Held flame clip with the same short attack and release as the former noise voice. */
export class FlamethrowerAudio {
  private readonly loop: SampleLoop;

  constructor(context: AudioContext, destination: AudioNode = context.destination) {
    this.loop = new SampleLoop(
      context,
      destination,
      'flamethrower',
      gainFromDb(audioMixDb.flamethrower),
      { attackSeconds: 0.065, releaseSeconds: 0.035, stopWhenSilent: true, loopStartSeconds: 0.2 },
    );
  }

  setPressed(pressed: boolean) {
    this.loop.setLevel(pressed ? 1 : 0);
  }
  silence() {
    this.loop.silence();
  }
  dispose() {
    this.loop.dispose();
  }
}
