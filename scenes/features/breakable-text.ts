import { featureScene, textTarget } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'breakable-text',
  description: 'Drive into a word and scatter its broken letter fragments.',
  spawn: { x: 130, y: 240, angleDeg: 0, speedMps: 7.5 },
  targets: [{ ...textTarget('BREAK', { breakable: true }), x: 390 }],
  commands: [
    { atMs: 0, input: { throttle: 0.65 } },
    { atMs: 1000, input: { throttle: 0, brake: 1 } },
  ],
  expect: { detachedPieces: 3, movedPieces: 3 },
  atMs: 1400,
  durationMs: 3400,
});
