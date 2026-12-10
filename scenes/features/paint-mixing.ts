import { featureScene } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'paint-mixing',
  description: 'Carry red paint into blue, mixing the pools and tire tracks.',
  spawn: { x: 130, y: 240, angleDeg: 0, speedMps: 3.4 },
  liquids: [
    { x: 300, y: 240, kind: 'paint', amount: 12, color: '#e03139' },
    { x: 500, y: 240, kind: 'paint', amount: 12, color: '#3b5bdb' },
  ],
  commands: [
    { atMs: 0, input: { throttle: 0.14 } },
    { atMs: 3200, input: { throttle: 0, brake: 1 } },
  ],
  expect: { paintMarks: 20, paintColors: 3 },
  atMs: 3600,
  durationMs: 4400,
});
