import { VehicleMasks } from '../../../packages/engine/src/physics/vehicle/vehicle-mask';
import { pickupParticleOrigins } from '../../../packages/engine/src/rendering/vehicle/pickup-particles';
import { Sparks } from '../../../packages/engine/src/rendering/weapons/sparks';
import { VehiclePickupLayer } from '../../../packages/engine/src/rendering/vehicle/vehicle-pickup-layer';
import {
  VehiclePickupEffect,
  type PickupEffectInput,
} from '../../../packages/engine/src/vehicle/pickup-effect';
import { vehiclePresets } from '../../../packages/engine/src/vehicle/presets';
import { vehicleImageFootprint } from '../../../packages/engine/src/vehicle/image-footprint';

const canvas = document.querySelector('canvas')!;
const context = canvas.getContext('2d')!;
const layer = new VehiclePickupLayer();
const effect = new VehiclePickupEffect();
const particles = new Sparks();
const masks = new VehicleMasks();
masks.forPreset(vehiclePresets.porsche911997);
particles.prepare();
const views = [
  [605, 460, 900],
  [1410, 460, 360],
];
const key = {};
const image = new Image();
image.src = vehiclePresets.porsche911997.image!.src;
await image.decode();
const footprint = vehicleImageFootprint(
  vehiclePresets.porsche911997,
  image.naturalWidth,
  image.naturalHeight,
);
const speed = document.querySelector<HTMLInputElement>('#speed')!;
const repeat = document.querySelector<HTMLInputElement>('#repeat')!;
const time = document.querySelector<HTMLInputElement>('#time')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;
const hex = document.querySelector<HTMLInputElement>('#hex')!;
const color = document.querySelector<HTMLInputElement>('#color')!;
let input: PickupEffectInput = { color: '#349dff', angle: Math.PI, velocity: 22 };
let frozen = false;
let clock = 0;
let previous = 0;
let lastTrigger = -100;
let drawn = false;
let stopped = false;
let previewVariation: number | undefined;
const samples: number[] = [];
function trigger(next: Partial<PickupEffectInput> = {}) {
  input = { ...input, velocity: Number(speed.value), ...next };
  if (typeof input.color === 'string') hex.value = color.value = input.color;
  effect.trigger(input);
  previewVariation = effect.active.at(-1)!.variation;
  frozen = false;
  lastTrigger = clock;
}
function emitParticles(seconds: number) {
  const body = masks.forPreset(vehiclePresets.porsche911997);
  for (const pulse of effect.active) {
    const origins = pickupParticleOrigins(pulse, body, seconds);
    for (const [x, y, length] of views) {
      const scale = length / body.lengthM;
      for (const point of origins)
        particles.pickup(
          { x: x + point.x * scale, y: y - point.y * scale },
          {
            x: Math.cos(pulse.angle) * pulse.velocity * scale,
            y: -Math.sin(pulse.angle) * pulse.velocity * scale,
          },
          { x: Math.cos(pulse.angle), y: -Math.sin(pulse.angle) },
          pulse.color,
          scale,
          Math.max(0.2, pulse.strength),
          1,
        );
    }
  }
}
function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#ffffff06';
  context.lineWidth = 1;
  for (let x = 0; x < canvas.width; x += 48) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, canvas.height);
    context.stroke();
  }
  for (let y = 0; y < canvas.height; y += 48) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(canvas.width, y);
    context.stroke();
  }
  context.fillStyle = '#91aaba';
  context.font = '22px system-ui';
  context.fillText('BODYWORK / REFRACTION', 86, 75);
  context.fillText('NORMAL DRIVING SIZE', 1175, 75);
  for (const [x, y, length] of views) {
    const width = (length * footprint.widthM) / footprint.lengthM;
    context.save();
    context.translate(x, y);
    context.shadowColor = '#00000090';
    context.shadowBlur = 40;
    context.shadowOffsetY = 18;
    // Paint only its shadow; the pulse replaces the body instead of covering a rigid copy.
    const shadowOffset = canvas.width * 2;
    context.shadowOffsetX = shadowOffset;
    context.drawImage(
      image,
      footprint.source.x,
      footprint.source.y,
      footprint.source.width,
      footprint.source.height,
      -length / 2 - shadowOffset,
      -width / 2,
      length,
      width,
    );
    context.shadowColor = 'transparent';
    context.shadowOffsetX = context.shadowOffsetY = 0;
    const start = performance.now();
    drawn = layer.draw(
      context,
      key,
      image,
      footprint.source,
      'pristine',
      length,
      width,
      effect.active,
      footprint.lengthM,
    );
    if (drawn) samples.push(performance.now() - start);
    else
      context.drawImage(
        image,
        footprint.source.x,
        footprint.source.y,
        footprint.source.width,
        footprint.source.height,
        -length / 2,
        -width / 2,
        length,
        width,
      );
    context.restore();
  }
  particles.draw(context, (point) => point, 1, { width: canvas.width, height: canvas.height });
  if (samples.length > 2000) samples.splice(0, samples.length - 2000);
  status.textContent = `${drawn ? 'Refracting' : 'Ready'} · ${Math.round(Number(speed.value))} m/s`;
}
document
  .querySelector('#front')!
  .addEventListener('click', () => trigger({ angle: Math.PI, origin: undefined }));
document
  .querySelector('#side')!
  .addEventListener('click', () => trigger({ angle: -Math.PI / 2, origin: undefined }));
document
  .querySelector('#diagonal')!
  .addEventListener('click', () => trigger({ angle: Math.PI * 0.75, origin: undefined }));
hex.addEventListener('input', () => {
  const valid = /^#[\da-f]{6}$/i.test(hex.value);
  hex.setCustomValidity(valid ? '' : 'Enter a six-digit hex color, such as #ff6b19.');
  if (valid) trigger({ color: hex.value as `#${string}` });
});
color.addEventListener('input', () => {
  hex.setCustomValidity('');
  trigger({ color: color.value as `#${string}` });
});
document.querySelector('#overlap')!.addEventListener('click', () => {
  trigger({ color: '#349dff', angle: Math.PI, origin: undefined });
  setTimeout(() => trigger({ color: '#b86cff', angle: -Math.PI / 2, origin: undefined }), 100);
  setTimeout(() => trigger({ color: '#37e6dc', angle: Math.PI * 0.75, origin: undefined }), 190);
});
speed.addEventListener('input', () => {
  document.querySelector('#speed-value')!.textContent = `${speed.value} m/s`;
});
time.addEventListener('input', () => {
  particles.reset();
  effect.reset();
  effect.trigger(input);
  if (previewVariation !== undefined) effect.active[0].variation = previewVariation;
  else previewVariation = effect.active[0].variation;
  effect.step((effect.active[0].duration * Number(time.value)) / 100);
  frozen = true;
  draw();
});
function frame(now: number) {
  if (stopped) return;
  const dt = previous ? Math.min(0.05, (now - previous) / 1000) : 0;
  previous = now;
  clock += dt;
  if (!frozen) {
    effect.step(dt);
    emitParticles(dt);
    particles.step(dt);
  }
  if (!frozen && repeat.checked && clock - lastTrigger > 0.95) trigger();
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const pickupReview = {
  layer,
  effect,
  particles,
  trigger,
  draw,
  samples,
  bodyPixels() {
    const body = document.createElement('canvas');
    body.width = 400;
    body.height = Math.round((272 * footprint.widthM) / footprint.lengthM) + 128;
    const local = body.getContext('2d')!;
    local.translate(body.width / 2, body.height / 2);
    layer.draw(
      local,
      key,
      image,
      footprint.source,
      'pristine',
      272,
      (272 * footprint.widthM) / footprint.lengthM,
      effect.active,
      footprint.lengthM,
    );
    return local.getImageData(0, 0, body.width, body.height);
  },
  stop() {
    stopped = true;
    layer.dispose();
    particles.dispose();
  },
  freeze(progress: number, next: Partial<PickupEffectInput> = {}) {
    particles.reset();
    effect.reset();
    input = { ...input, ...next };
    effect.trigger(input);
    if (previewVariation !== undefined) effect.active[0].variation = previewVariation;
    else previewVariation = effect.active[0].variation;
    effect.step(effect.active[0].duration * progress);
    frozen = true;
    draw();
  },
};
Object.assign(window, { pickupReview });
export type PickupReview = typeof pickupReview;
window.addEventListener('pagehide', () => {
  layer.dispose();
  particles.dispose();
});

canvas.addEventListener('pointerdown', (event) => {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) * canvas.width) / rect.width;
  const y = ((event.clientY - rect.top) * canvas.height) / rect.height;
  for (const [cx, cy, length] of views) {
    const width = (length * footprint.widthM) / footprint.lengthM;
    const origin = { x: (x - cx) / length, y: (cy - y) / width };
    if (Math.abs(origin.x) <= 0.5 && Math.abs(origin.y) <= 0.5) {
      trigger({ origin, angle: Math.atan2(-origin.y * width, -origin.x * length) });
      break;
    }
  }
});
