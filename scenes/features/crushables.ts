import { featureScene } from '../../scripts/scenes/model.ts';
const src = new URL('../../apps/site/src/assets/ants/ant.webp', import.meta.url).href;
const crushedSrc = new URL('../../apps/site/src/assets/ants/ant-crushed.webp', import.meta.url)
  .href;
export default featureScene({
  name: 'crushables',
  description: 'Drive over three ants, flatten them, and spread small green paint spills.',
  viewport: { width: 1000, height: 480 },
  spawn: { x: 140, y: 240, angleDeg: 0, speedMps: 3 },
  targets: [340, 475, 610].map((x, index) => ({
    kind: 'image' as const,
    x,
    y: index % 2 ? 215 : 200,
    width: 50,
    height: 50,
    src,
    crushedSrc,
    object: { crushable: { crushedClass: 'is-crushed', crushedPaintColor: '#8caa27' } },
  })),
  commands: [
    { atMs: 0, input: { throttle: 0.12 } },
    { atMs: 4200, input: { throttle: 0, brake: 1 } },
  ],
  expect: { crushes: 3, liquidBytes: 1000, paintMarks: 20 },
  atMs: 3600,
  durationMs: 5500,
});
