import { weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'oil-slick',
  description: 'A donut opens into a low-grip slide; only the affected car is shown.',
  viewport: { width: 900, height: 560 },
  spawn: { x: 380, y: 430, angleDeg: 0, speedMps: 4, spin: 2.5 },
  commands: [
    { atMs: 0, input: { throttle: 0.85, steer: 1, action: false } },
    { atMs: 1200, effect: 'oil', input: { throttle: 0.25, steer: -0.4, action: false } },
    { atMs: 1600, input: { throttle: 0, steer: 0, brake: 1 } },
  ],
  atMs: 1500,
  durationMs: 2800,
});
