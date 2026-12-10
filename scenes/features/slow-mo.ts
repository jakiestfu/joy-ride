import { featureScene } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'slow-mo',
  description: 'A smoky donut ramps into slow motion, then returns to full speed.',
  viewport: { width: 900, height: 560 },
  spawn: { x: 400, y: 430, angleDeg: 0, speedMps: 3.6 },
  commands: [
    { atMs: 0, input: { throttle: 0.85, steer: 1 } },
    {
      atMs: 800,
      slowMo: { active: true, options: { speedFactor: 0.18, rampMs: 350, zoomFactor: 0 } },
    },
    { atMs: 2600, slowMo: { active: false } },
    { atMs: 4100, input: { throttle: 0, steer: 0, brake: 1 } },
  ],
  expect: { slowMoSteps: 150 },
  atMs: 1850,
  durationMs: 5200,
});
