import { featureScene, textTarget } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'pushables',
  description: 'Nudge loose letters, then push harder so they slide and rotate.',
  spawn: { x: 220, y: 255, angleDeg: 0, speedMps: 2.2 },
  targets: [{ ...textTarget('MOVE', { pushable: true }), x: 400 }],
  commands: [
    { atMs: 0, input: { throttle: 0.08 } },
    { atMs: 1200, input: { throttle: 0.6 } },
    { atMs: 2250, input: { throttle: 0, brake: 1 } },
  ],
  expect: { movedPieces: 1 },
  atMs: 2300,
  durationMs: 3800,
});
