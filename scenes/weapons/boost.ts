import { hold, weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'boost',
  description: 'A rolling car accelerates into a short boost burst, then brakes.',
  spawn: { x: 100, y: 240, angleDeg: 0, speedMps: 2 },
  commands: [
    { atMs: 0, input: { throttle: 0.8 } },
    ...hold('boost', 350, 850),
    { atMs: 1100, input: { throttle: 0, brake: 1 } },
  ],
  atMs: 750,
  durationMs: 2400,
});
