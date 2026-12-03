import { mount } from '@joy-ride/embed';
import { EngineAudio } from '@joy-ride/engine/audio';

const params = new URLSearchParams(location.search);
let audioStarts = 0;
EngineAudio.prototype.start = async function () {
  if (this.outputVolume > 0) audioStarts++;
};
let nativeClicks = 0;
document.querySelector('#native')!.addEventListener('click', () => nativeClicks++);
let ready = false;
let readyError: string | null = null;
const ride = await mount({
  ...(params.has('vehicle') ? { player: { vehicle: params.get('vehicle')! } } : {}),
  game: {
    requireFocus: params.has('global')
      ? false
      : params.has('boolean')
        ? true
        : { text: 'Focus the vehicle to drive', showAfter: 0 },
    autoFocus: params.has('autofocus'),
    hint: params.has('nohint') ? false : { text: 'Now you can drive', showAfter: 0 },
    masterVolume: params.has('muted') ? 0 : 0.25,
    showToolbar: false,
    viewportWalls: false,
  },
  dialog: { showTouchControls: false },
  persist: { audio: false, vehicle: false },
  entry: {
    target: '#arrival',
    delayMs: params.has('delayed') ? 1500 : 0,
    approach: { angleRad: 0, distancePx: 140, initialSpeedMps: 9 },
    handbrake: { steer: -0.1 },
  },
});
void ride.ready.then(
  () => {
    ready = true;
  },
  (error) => {
    readyError = String(error);
  },
);
const audit = {
  ride,
  get ready() {
    return ready;
  },
  get readyError() {
    return readyError;
  },
  get audioStarts() {
    return audioStarts;
  },
  get nativeClicks() {
    return nativeClicks;
  },
};
Object.assign(window, { focusAudit: audit });
