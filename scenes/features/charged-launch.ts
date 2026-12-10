import { featureScene } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'charged-launch',
  description: 'Hold a burnout with Shift, charge the boost, then release into a launch.',
  spawn: { x: 150, y: 240, angleDeg: 0 },
  commands: [
    { atMs: 0, input: { throttle: 1, action: true, boost: true } },
    { atMs: 1350, input: { action: false } },
    { atMs: 2150, input: { throttle: 0, brake: 1, boost: false } },
  ],
  expect: { burnoutSteps: 100, chargedSteps: 10, boostSteps: 30 },
  atMs: 1750,
  durationMs: 3600,
});
