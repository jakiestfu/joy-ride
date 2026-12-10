import { featureScene } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'paint-burnout',
  description: 'Burn out in paint, throw droplets, and pull away with colored tracks.',
  spawn: { x: 330, y: 240, angleDeg: 0 },
  liquids: [{ x: 305, y: 240, kind: 'paint', amount: 18, color: '#e03139' }],
  commands: [
    { atMs: 0, input: { throttle: 1, action: true } },
    { atMs: 1700, input: { action: false, throttle: 0.65 } },
    { atMs: 2600, input: { throttle: 0, brake: 1 } },
  ],
  expect: { burnoutSteps: 100, paintMarks: 20 },
  atMs: 1900,
  durationMs: 3900,
});
