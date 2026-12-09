import { BrowserSession } from '@joy-ride/browser';
import type { GameWorld } from '@joy-ride/engine/engine';
import { getVehiclePreset } from '@joy-ride/engine/vehicles';
import type { Renderer } from '@joy-ride/engine/rendering';

const params = new URLSearchParams(location.search);
const dark = params.get('theme') === 'dark';
const preset = getVehiclePreset(params.get('vehicle') ?? 'porsche-911-997');
if (!preset) throw new Error('Unknown vehicle preset');
document.body.dataset.theme = dark ? 'dark' : 'light';

let world: GameWorld | undefined;
let arrivalComplete = false;
const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
const session = new BrowserSession(canvas, {
  overlay: true,
  preset,
  spawnTarget: { current: document.querySelector<HTMLElement>('#arrival') },
  initialAngle: Math.PI / 4,
  paused: true,
  audioEnabled: false,
  masterVolume: 0,
  toolsEnabled: false,
  autoPaint: false,
  viewportWalls: false,
  showHealthBars: false,
  showVehicleMarkers: false,
  quality: 'high',
  surfaceTone: dark ? 'dark' : 'light',
  lighting: { headlights: dark, taillights: dark, brakeLights: true },
  onReady: (value) => {
    world = value;
  },
});

// Capture-only recipe: these are the homepage's entrance parameters, copied deliberately.
const scenes = {
  'scene-1': () =>
    session.handle.enterAt({
      target: document.querySelector('#arrival')!,
      approach: { angleRad: -0.12, distancePx: 380, initialSpeedMps: 31, fadeFraction: 0.5 },
      handbrake: { steer: -0.16 },
    }),
};

const sceneCapture = {
  get ready() {
    if (!world) return false;
    const image = (world.renderer as Renderer).vehicleImageLoadState(preset);
    if (image === 'failed') throw new Error(`Could not load the ${preset.id} vehicle image`);
    return image === 'ready';
  },
  start(scene: string) {
    if (!Object.hasOwn(scenes, scene))
      throw new Error(`Unknown scene: ${scene}. Available: ${Object.keys(scenes).join(', ')}`);
    session.update({ paused: false });
    arrivalComplete = false;
    void scenes[scene as keyof typeof scenes]().then((result) => {
      arrivalComplete = result === 'completed';
    });
  },
  status() {
    if (!world) throw new Error('Scene is not ready');
    const vehicle = world.primaryVehicle;
    const speedMps = Math.hypot(vehicle.sim.body.velocity.x, vehicle.sim.body.velocity.y);
    const spin = Math.abs(vehicle.sim.body.spin);
    const smokeBytes =
      world.renderer.managedMemoryGroups.find((group) => group.label === 'Smoke')?.bytes ?? 0;
    return {
      arrivalComplete,
      pose: session.handle.getPose(),
      speedMps,
      spin,
      smokeBytes,
      settled: arrivalComplete && speedMps < 0.01 && spin < 0.01 && smokeBytes === 0,
    };
  },
  stop() {
    session.update({ paused: true });
  },
  frame(readme = false) {
    return captureCanvas(readme).toDataURL('image/png').split(',')[1];
  },
  snapshot(readme = false) {
    if (!world) throw new Error('Scene is not ready');
    const vehicle = world.primaryVehicle;
    const renderer = world.renderer as Renderer;
    const center = readme ? renderer.screen(vehicle.sim.body.position) : undefined;
    const output = captureCanvas(readme, center);
    const pixels = output.getContext('2d')!.getImageData(0, 0, output.width, output.height).data;
    let transparent = 0,
      visible = 0,
      red = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 0) transparent++;
      else visible++;
      if (pixels[i + 3] > 20 && pixels[i] > pixels[i + 1] * 1.4 && pixels[i] > pixels[i + 2] * 1.4)
        red++;
    }
    return {
      // Export the actual composited renderer, including the alpha of smoke, beams and shadows.
      png: output.toDataURL('image/png').split(',')[1],
      width: output.width,
      height: output.height,
      pose: session.handle.getPose(),
      speedMps: Math.hypot(vehicle.sim.body.velocity.x, vehicle.sim.body.velocity.y),
      controls: vehicle.sim.lastInput,
      lights: session.handle.getLighting(),
      memory: renderer.managedMemoryGroups,
      transparent,
      visible,
      red,
    };
  },
  dispose: () => session.dispose(),
};

function captureCanvas(readme: boolean, center?: { x: number; y: number }): HTMLCanvasElement {
  if (!world) throw new Error('Scene is not ready');
  if (!readme) return canvas;
  // Keep a fixed stage for the entrance animation. The fallback still centers
  // the car at its captured position instead of leaving it midway off to one side.
  const scale = canvas.width / innerWidth;
  const output = document.createElement('canvas');
  output.width = Math.round(560 * scale);
  output.height = Math.round(200 * scale);
  const context = output.getContext('2d')!;
  context.drawImage(
    canvas,
    Math.round((center ? center.x - 280 : 250) * scale),
    Math.round((center ? center.y - 100 : 370) * scale),
    output.width,
    output.height,
    0,
    0,
    output.width,
    output.height,
  );
  context.globalCompositeOperation = 'destination-in';
  const edge = context.createLinearGradient(0, 0, output.width, 0);
  edge.addColorStop(0, '#fff');
  edge.addColorStop(0.78, '#fff');
  edge.addColorStop(1, '#fff0');
  context.fillStyle = edge;
  context.fillRect(0, 0, output.width, output.height);
  return output;
}
Object.assign(window, { sceneCapture });
export type SceneCapture = typeof sceneCapture;
