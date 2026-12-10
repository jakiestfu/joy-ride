import { featureScene } from '../../scripts/scenes/model.ts';
export default featureScene({
  name: 'paintable-html',
  description: 'A colored div and a rounded HTML button deform into mixed paint under the tires.',
  spawn: { x: 140, y: 240, angleDeg: 0, speedMps: 3 },
  targets: [
    {
      kind: 'paint',
      x: 280,
      y: 185,
      width: 120,
      height: 110,
      background: '#0ea5e9',
      object: { liquid: { kind: 'paint' } },
    },
    {
      kind: 'button',
      text: 'PAINT ME',
      x: 480,
      y: 190,
      width: 160,
      height: 100,
      fontSize: 24,
      background: '#facc15',
      textColor: '#18181b',
      borderRadius: 24,
      object: { liquid: { kind: 'paint' } },
    },
  ],
  commands: [
    { atMs: 0, input: { throttle: 0.16 } },
    { atMs: 3400, input: { throttle: 0, brake: 1 } },
  ],
  expect: { paintMarks: 20, paintColors: 3 },
  atMs: 3000,
  durationMs: 4600,
});
