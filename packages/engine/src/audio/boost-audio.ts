import { SampleLoop } from './sample-audio';
import { audioMixDb, gainFromDb } from './audio-mix';

/** One rising burst per press; the recording ends naturally without repeating. */
export class BoostAudio {
  private readonly loop: SampleLoop;

  constructor(context: AudioContext, destination: AudioNode = context.destination) {
    this.loop = new SampleLoop(context, destination, 'boost', gainFromDb(audioMixDb.boost), {
      attackSeconds: 0.12,
      releaseSeconds: 0.055,
      loop: false,
      stopWhenSilent: true,
    });
  }

  setBoosting(boosting: boolean) {
    this.loop.setLevel(boosting ? 1 : 0);
  }
  silence() {
    this.loop.silence();
  }
  dispose() {
    this.loop.dispose();
  }
}
