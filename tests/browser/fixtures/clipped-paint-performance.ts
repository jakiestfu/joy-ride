const JoyRide = (await import('../../../packages/embed/src/index.tsx')).default;
const rows = document.querySelector<HTMLElement>('#rows')!;
for (let i = 0; i < 12; i++) {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<svg class="blob" viewBox="0 0 240 180">
    <defs>
      <clipPath id="blob-${i}" clipPathUnits="objectBoundingBox"><path d="M.1 .36 C.12 .08 .6 .03 .84 .18 C1 .28 .98 .67 .81 .86 C.55 1 .14 .96 .06 .7 Z" /></clipPath>
      <pattern id="stripes-${i}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><rect width="12" height="12" fill="transparent" /><rect width="2" height="12" fill="#6853ff" /></pattern>
    </defs>
    <rect x="24" y="18" width="240" height="180" clip-path="url(#blob-${i})" fill="#d8b8fa" />
    <rect x="0" y="0" width="240" height="180" clip-path="url(#blob-${i})" fill="url(#stripes-${i})" />
  </svg><p>Clipped paint ${i + 1}</p>`;
  rows.append(row);
}
const timings: NonNullable<Window['__drivePerf']> = {};
window.__drivePerf = timings;
const counts: NonNullable<Window['__driveDrawCounts']> = {};
window.__driveDrawCounts = counts;
window.ride = JoyRide.mount({ game: { autoPaint: true } });
await window.ride.ready;
// Image readiness and automatic paint discovery complete independently.
while (!document.querySelector('.joy-ride-auto-paint')) await new Promise(requestAnimationFrame);
const { measureElementBox, elementContains } =
  await import('../../../packages/engine/src/physics/dom-collisions/contact/element-shape.ts');
const firstPaint = document.querySelector<SVGGraphicsElement>('.joy-ride-auto-paint')!;
const targetRect = firstPaint.getBoundingClientRect();
const targetPoint = {
  x: targetRect.left + targetRect.width / 2 + scrollX,
  y: targetRect.top + targetRect.height / 2 + scrollY,
};
const firstShape = measureElementBox(firstPaint, { x: 0, y: 0 });
if (firstShape) elementContains(firstShape, targetPoint);
const hitBuilds = counts['svg collision mask builds'] ?? 0;
const secondShape = measureElementBox(firstPaint, { x: 0, y: 0 });
if (secondShape) elementContains(secondShape, targetPoint);
const svgHitMaskReused =
  !!firstShape && !!secondShape && (counts['svg collision mask builds'] ?? 0) === hitBuilds;
await new Promise((resolve) => setTimeout(resolve, 300));
const button = document.querySelector<HTMLButtonElement>('#measure')!;
button.disabled = false;
button.addEventListener('click', async () => {
  button.disabled = true;
  const geometryBefore = counts['dom paint geometry measures'] ?? 0;
  const descriptorsBefore = counts['liquid seed descriptors'] ?? 0;
  const frames = [];
  let previous = performance.now();
  for (let step = 0; step < 90; step++) {
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    frames.push(now - previous);
    previous = now;
    window.scrollTo(0, Math.min(document.documentElement.scrollHeight, step * 38));
  }
  frames.sort((a, b) => a - b);
  const seed = timings['liquid.seed'];
  const authoring = timings['liquid.authoring'];
  const result = {
    svgHitMaskInvalidated: false,
    pass: false,
    seeded: seed?.count ?? 0,
    maxSeedMs: seed?.max ?? 0,
    maxAuthoringMs: authoring?.max ?? 0,
    maxMaskMs: timings['liquid.mask']?.max ?? 0,
    averageMaskMs: timings['liquid.mask']?.count
      ? timings['liquid.mask'].ms / timings['liquid.mask'].count
      : 0,
    maxFluidSeedMs: timings['liquid.seedMask']?.max ?? 0,
    p95FrameMs: frames[Math.ceil(frames.length * 0.95) - 1],
    svgHitMaskReused,
    svgLiquidMaskBuilds: counts['svg liquid mask builds'] ?? 0,
    geometryMeasures: counts['dom paint geometry measures'] ?? 0,
    seedDescriptors: counts['liquid seed descriptors'] ?? 0,
    geometryMeasuresDuringScroll: (counts['dom paint geometry measures'] ?? 0) - geometryBefore,
    seedDescriptorsDuringScroll: (counts['liquid seed descriptors'] ?? 0) - descriptorsBefore,
    fieldReseeds: counts['liquid field reseeds'] ?? 0,
  };
  const clipPath = firstPaint.ownerSVGElement!.querySelector<SVGPathElement>('clipPath path')!;
  const originalPath = clipPath.getAttribute('d')!;
  const beforeShapeChange = counts['svg collision mask builds'] ?? 0;
  clipPath.setAttribute('d', originalPath.replace('M.1 ', 'M.11 '));
  const changedShape = measureElementBox(firstPaint, { x: 0, y: 0 });
  if (changedShape) elementContains(changedShape, targetPoint);
  result.svgHitMaskInvalidated =
    (counts['svg collision mask builds'] ?? 0) === beforeShapeChange + 1;
  clipPath.setAttribute('d', originalPath);
  result.pass =
    result.seeded >= 10 &&
    result.geometryMeasuresDuringScroll === 0 &&
    result.seedDescriptorsDuringScroll === 0 &&
    result.maxAuthoringMs < 70 &&
    result.averageMaskMs < 10 &&
    result.p95FrameMs < 30 &&
    result.svgHitMaskReused &&
    result.svgHitMaskInvalidated &&
    result.svgLiquidMaskBuilds <= 12;
  document.querySelector<HTMLOutputElement>('#result')!.textContent = JSON.stringify(result);
});
