import { recordingScenes } from '../../../scenes/index.ts';
import { ScenePlayer } from '../../../scripts/scenes/player.ts';
import { getVehiclePreset } from '@joy-ride/engine/vehicles';

const params = new URLSearchParams(location.search);
const scene = recordingScenes.find(
  (item) => item.name === params.get('scene') && item.group !== 'arrival',
);
if (!scene) throw new Error('Choose a scripted scene from the recording catalog.');
const preset = getVehiclePreset(params.get('vehicle') ?? 'porsche-911-997');
if (!preset) throw new Error('Unknown vehicle preset.');
const player = new ScenePlayer(
  scene,
  document.querySelector<HTMLCanvasElement>('canvas')!,
  preset,
  params.get('theme') === 'dark',
  Number(params.get('seed') ?? 42),
);
let ready = false;
void player.ready.then(() => {
  ready = true;
});
const recordingCapture = {
  get ready() {
    return ready;
  },
  advanceTo: (timeMs: number) => player.advanceTo(timeMs),
  status: () => player.inspect(),
  reset: () => player.reset(),
  dispose: () => player.dispose(),
};
Object.assign(window, { recordingCapture });
export type RecordingCapture = typeof recordingCapture;
