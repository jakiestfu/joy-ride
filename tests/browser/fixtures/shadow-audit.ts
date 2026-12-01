import { createVehicleShadow } from '../../../packages/engine/src/rendering/vehicle/vehicle-shadow';
import { vehicleImageFootprint } from '../../../packages/engine/src/vehicle/image-footprint';
import { vehiclePresets } from '../../../packages/engine/src/vehicle/presets';

function edgeMetrics(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not read the baked shadow');
  const row = context.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
  const alpha = Array.from({ length: canvas.width }, (_, x) => row[x * 4 + 3]);
  const peak = Math.max(...alpha);
  const low = peak * 0.1;
  const high = peak * 0.9;
  const leftLow = alpha.findIndex((value) => value >= low);
  const leftHigh = alpha.findIndex((value) => value >= high);
  const rightLow = alpha.findLastIndex((value) => value >= low);
  const rightHigh = alpha.findLastIndex((value) => value >= high);
  return {
    peakAlpha: peak,
    leftTransitionPx: leftHigh - leftLow,
    rightTransitionPx: rightLow - rightHigh,
    partialPixels: alpha.filter((value) => value >= low && value < high).length,
  };
}

const result = document.querySelector<HTMLPreElement>('#result');
const scene = document.querySelector<HTMLCanvasElement>('#scene');
if (!result || !scene) throw new Error('Shadow audit fixture is incomplete');

const preset = vehiclePresets.porsche911997;
const image = new Image();
image.src = preset.image!.src;
await image.decode();
const bakeStarted = performance.now();
const shadow = createVehicleShadow(image, preset, null, 64, 1);
const bakeMs = performance.now() - bakeStarted;
if (!shadow?.soft || !shadow.close) throw new Error('Could not bake the vehicle shadow');

const soft = edgeMetrics(shadow.soft.canvas);
const close = edgeMetrics(shadow.close.canvas);
const footprint = vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight);
const context = scene.getContext('2d');
if (!context) throw new Error('Could not draw the vehicle shadow fixture');
context.fillStyle = '#f4f5f1';
context.fillRect(0, 0, scene.width, scene.height);
const carWidth = footprint.lengthM * shadow.pixelsPerMeter;
const carHeight = footprint.widthM * shadow.pixelsPerMeter;
const left = (scene.width - carWidth) / 2;
const top = (scene.height - carHeight) / 2;
context.globalAlpha = 0.43;
context.drawImage(shadow.soft.canvas, left - shadow.soft.padding, top + 8 - shadow.soft.padding);
context.globalAlpha = 0.14;
context.drawImage(shadow.close.canvas, left - shadow.close.padding, top + 5 - shadow.close.padding);
context.globalAlpha = 1;
context.drawImage(
  image,
  footprint.source.x,
  footprint.source.y,
  footprint.source.width,
  footprint.source.height,
  left,
  top,
  carWidth,
  carHeight,
);

result.textContent = JSON.stringify({
  browser: navigator.userAgent,
  imageLoaded: image.naturalWidth > 0,
  canvasFilterSupported: 'filter' in context,
  bakeMs,
  soft,
  close,
  softEdgePass:
    soft.peakAlpha > 100 &&
    soft.leftTransitionPx >= 5 &&
    soft.rightTransitionPx >= 5 &&
    soft.partialPixels >= 10,
});
