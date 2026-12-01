import { SampleLoop } from './sample-audio';
import { audioMixDb, gainFromDb } from './audio-mix';

/** Rising boost clip: the first 0.75 seconds play once, then its held tail loops. */
export class BoostAudio {
  private readonly loop: SampleLoop;

  constructor(context: AudioContext, destination: AudioNode = context.destination) {
    this.loop = new SampleLoop(context, destination, 'boost', gainFromDb(audioMixDb.boost), {
      attackSeconds: 0.12,
      releaseSeconds: 0.055,
      loopStartSeconds: 0.75,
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
