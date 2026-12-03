import { NoiseLoop } from './noise-audio';
import { audioMixDb, gainFromDb } from './audio-mix';

/** Held, filtered noise shared by flames and rocket exhaust. */
export class FlamethrowerAudio {
  private readonly loop: NoiseLoop;

  constructor(context: AudioContext, destination: AudioNode = context.destination) {
    this.loop = new NoiseLoop(context, destination, 'flame', gainFromDb(audioMixDb.flamethrower));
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
