import { hold, weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'ghost-mode',
  description: 'A slow-moving ghost car passes through a solid wall.',
  spawn: { x: 180, y: 240, angleDeg: 0, speedMps: 2.5 },
  targets: [{ kind: 'wall', x: 435, y: 110, width: 30, height: 260, object: { solid: true } }],
  commands: [
    { atMs: 0, input: { throttle: 0.08 } },
    ...hold('ghost', 250, 4500),
    { atMs: 5000, input: { throttle: 0, brake: 1 } },
  ],
  atMs: 3100,
  durationMs: 6000,
});
