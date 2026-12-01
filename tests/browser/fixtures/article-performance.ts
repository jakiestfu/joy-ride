import { BrowserSession } from '@joy-ride/browser';
import type { GameWorld } from '../../../packages/engine/src/game/game-world';
import type { DomCollisions } from '../../../packages/engine/src/physics/dom-collisions';
import type { TextRun } from '../../../packages/engine/src/physics/artwork/artwork-types';

const query = new URLSearchParams(location.search);
const paragraphCount = Math.max(12, Math.min(30, Number(query.get('paragraphs') ?? 12)));
const seed = 0x4a525049;
const originalRandom = Math.random;
let randomState = seed;
Math.random = () => (randomState = (Math.imul(1664525, randomState) + 1013904223) >>> 0) / 2 ** 32;
const gpuProbe = document.createElement('canvas').getContext('webgl2');
const gpuInfo = gpuProbe?.getExtension('WEBGL_debug_renderer_info');
const gpuRenderer = gpuProbe
  ? gpuProbe.getParameter(gpuInfo?.UNMASKED_RENDERER_WEBGL ?? gpuProbe.RENDERER)
  : 'WebGL2 unavailable';
gpuProbe?.getExtension('WEBGL_lose_context')?.loseContext();
const sentences = [
  'Urban transport developed around streets that connect homes, markets, workshops, and public spaces.',
  'A street network carries people and goods while its layout shapes the growth of surrounding neighborhoods.',
  'Vehicles share these routes with pedestrians, bicycles, public transit, and many kinds of street furniture.',
  'The design of an intersection affects travel time, access, safety, and the use of the land around it.',
  'Maps, images, historical records, and physical remains describe how each network changed over time.',
];
const body = document.querySelector<HTMLElement>('#body')!;
const art = `<svg viewBox="0 0 210 135" role="img" aria-label="Illustrated street map" data-jr-breakable data-jr-burnable data-jr-burnable-burn-seconds="20"><rect width="210" height="135" fill="#d9e8d5"/><path d="M0 20 210 100M10 135 160 0M0 98 210 24" stroke="#fbfcfa" stroke-width="13"/><path d="M0 20 210 100M10 135 160 0M0 98 210 24" stroke="#9a9f92" stroke-width="2"/><path d="M25 35h35v25H25zm128 57h32v22h-32zM93 77h28v31H93z" fill="#b7a99c"/></svg>`;
const imageSource = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 135"><rect width="210" height="135" fill="#c8d9e6"/><path d="M0 82 210 42M64 0v135M154 0v135" stroke="#f8f8f0" stroke-width="16"/><circle cx="105" cy="67" r="18" fill="#bc9971"/></svg>')}`;
for (let index = 0; index < paragraphCount; index++) {
  if (index % 4 === 0) {
    const heading = document.createElement('h2');
    heading.dataset.jrPushable = '';
    heading.textContent =
      ['Origins', 'Street networks', 'Modern use', 'Research'][index / 4] ?? 'Further development';
    body.append(heading);
  }
  if (index === 2 || index === 7) {
    const figure = document.createElement('figure');
    figure.innerHTML = `${art}<figcaption data-jr-pushable>Plan of a connected street network</figcaption>`;
    body.append(figure);
  }
  if (index === 5 || index === 10) {
    const figure = document.createElement('figure');
    const image = document.createElement('img');
    image.src = imageSource;
    image.alt = 'Diagram of a street junction';
    image.dataset.jrBreakable = '';
    image.dataset.jrBurnable = '';
    figure.append(image);
    const caption = document.createElement('figcaption');
    caption.dataset.jrPushable = '';
    caption.textContent = 'A diagram included as an ordinary image element';
    figure.append(caption);
    body.append(figure);
  }
  const paragraph = document.createElement('p');
  paragraph.dataset.jrPushable = '';
  paragraph.textContent = Array.from(
    { length: 3 },
    (_, n) => sentences[(index + n) % sentences.length],
  ).join(' ');
  body.append(paragraph);
}

let readyWorld: GameWorld | undefined;
await Promise.all([...body.querySelectorAll('img')].map((image) => image.decode()));
const session = new BrowserSession(document.querySelector<HTMLCanvasElement>('#world')!, {
  overlay: true,
  initialMode: 'car',
  initialAngle: 0,
  audioEnabled: false,
  idleSound: false,
  masterVolume: 0,
  showToolbar: false,
  viewportWalls: false,
  quality: 'medium',
  automatedInput: { throttle: 0, steer: 0, action: false },
  onReady: (world) => {
    readyWorld = world;
  },
});
const button = document.querySelector<HTMLButtonElement>('#measure')!;
const output = document.querySelector<HTMLOutputElement>('#result')!;
const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
while (!readyWorld) await nextFrame();
const collisions = readyWorld.collisions as DomCollisions;
while (!collisions['runs'].length) await nextFrame();
button.disabled = false;
output.textContent = `Ready: ${collisions['runs'].length} artwork runs`;

function summary(intervals: number[]) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const quantile = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
  return {
    frames: intervals.length,
    fps: (intervals.length * 1000) / intervals.reduce((sum, value) => sum + value, 0),
    p50Ms: quantile(0.5),
    p95Ms: quantile(0.95),
    p99Ms: quantile(0.99),
    maxMs: sorted.at(-1),
    over16_7Ms: intervals.filter((value) => value > 16.7).length,
    missedFrames: intervals.filter((value) => value > 25).length,
    over33_3Ms: intervals.filter((value) => value > 33.3).length,
  };
}

function gpuSummary(groups: Window['__driveGpu']) {
  return Object.fromEntries(
    Object.entries(groups ?? {}).map(([name, timing]) => {
      const sorted = [...timing.samples].sort((a, b) => a - b);
      return [
        name,
        {
          count: timing.count,
          averageMs: timing.ms / timing.count,
          p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)],
          maxMs: timing.max,
          totalMs: timing.ms,
        },
      ];
    }),
  );
}

async function measure(durationMs: number, sample = () => {}) {
  const frames: number[] = [],
    longTasks: number[] = [],
    timedFrames: { at: number; interval: number }[] = [];
  let cameraAttributeWrites = 0;
  const cameraObserver = new MutationObserver((records) => {
    cameraAttributeWrites += records.length;
  });
  cameraObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ['data-jr-virtual-camera'],
  });
  const mutationCounts = new Map();
  const mutationObserver = query.has('diagnostic')
    ? new MutationObserver((records) => {
        for (const record of records) {
          const target =
            record.target instanceof Element ? record.target : record.target.parentElement;
          const category = target?.closest('[data-jr-ui]')
            ? 'ui'
            : target?.closest('[data-jr-text-run]')
              ? 'text-run'
              : target?.closest('[data-jr-overlay]')
                ? 'overlay'
                : (target?.tagName.toLowerCase() ?? 'other');
          const key = `${record.type}:${record.attributeName ?? ''}:${category}`;
          mutationCounts.set(key, (mutationCounts.get(key) ?? 0) + 1);
        }
      })
    : null;
  mutationObserver?.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) longTasks.push(entry.duration);
  });
  try {
    observer.observe({ type: 'longtask' });
  } catch {
    /* Unsupported browser. */
  }
  let first: number | undefined, previous: number | undefined;
  let visible = document.visibilityState === 'visible';
  const visibility = () => {
    visible &&= document.visibilityState === 'visible';
  };
  document.addEventListener('visibilitychange', visibility);
  while (true) {
    const now = await nextFrame();
    sample();
    first ??= now;
    if (previous !== undefined) {
      frames.push(now - previous);
      timedFrames.push({ at: now - first, interval: now - previous });
    }
    previous = now;
    if (now - first >= durationMs) break;
  }
  observer.disconnect();
  cameraObserver.disconnect();
  mutationObserver?.disconnect();
  document.removeEventListener('visibilitychange', visibility);
  return {
    ...summary(frames),
    visible,
    longTasks: longTasks.length,
    longestTaskMs: Math.max(0, ...longTasks),
    seconds: Array.from({ length: Math.ceil(durationMs / 1000) }, (_, index) => {
      const intervals = timedFrames
        .filter((frame) => frame.at >= index * 1000 && frame.at < (index + 1) * 1000)
        .map((frame) => frame.interval);
      return intervals.length ? summary(intervals) : null;
    }),
    cameraAttributeWrites,
    ...(mutationObserver ? { mutationCounts: Object.fromEntries(mutationCounts) } : {}),
  };
}

const center = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 + window.scrollX,
    y: rect.top + rect.height / 2 + window.scrollY,
  };
};
const impact = (element: Element, ignite: boolean, impulse = 0.02, damage = 0) =>
  collisions.applyAreaImpact(center(element), {
    radiusPx: 105,
    coreRadiusPx: 0,
    damage,
    impulse,
    ignite,
  });
button.addEventListener('click', async () => {
  button.disabled = true;
  output.textContent = 'Warming up…';
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
  const firstParagraph = body.querySelector('p')!;
  const firstSvg = body.querySelector('svg')!;
  const firstImage = body.querySelector('img')!;
  const nativeImages = [...body.querySelectorAll('img')];
  const imageRuns = () =>
    nativeImages.map((image) => collisions['runs'].find((run) => run.graphic === image));
  const glyphs = () => collisions['runs'].flatMap((run) => run.glyphs);
  const pushableGlyphs = collisions['runs']
    .filter((run) => run.kind === 'pushable')
    .reduce((sum, run) => sum + run.glyphs.length, 0);
  const nativeImagesAsArtwork = collisions['runs'].filter(
    (run) => run.graphic instanceof HTMLImageElement && nativeImages.includes(run.graphic),
  ).length;
  const svgArtwork = collisions['runs'].filter((run) => run.graphic === firstSvg).length;
  const start = center(firstParagraph);
  session.handle.resetTo({ xPx: start.x - 210, yPx: start.y, angleRad: 0 });
  const startPose = session.handle.getPose();
  await measure(2500);
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
  output.textContent = 'Measuring idle article…';
  // `?window=idle` moves the trace markers to the parked phase.
  const traceIdle = new URLSearchParams(location.search).get('window') === 'idle';
  if (traceIdle) console.timeStamp('JR_BENCHMARK_START');
  const idle = await measure(5000);
  if (traceIdle) console.timeStamp('JR_BENCHMARK_END');
  randomState = seed;
  session.update({ automatedInput: { throttle: 0.4, steer: 0, action: false } });
  impact(firstParagraph, false);
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
  output.textContent = 'Measuring driving through pushable text…';
  const drivingScrollStart = window.scrollY;
  const driving = await measure(5000);
  const drivingScrollEnd = window.scrollY;
  const drivingStages = structuredClone(window.__drivePerf);
  const drivingCounts = structuredClone(window.__driveDrawCounts);
  const drivingPose = session.handle.getPose();
  const drivingTravelPx =
    drivingPose && startPose
      ? Math.hypot(drivingPose.xPx - startPose.xPx, drivingPose.yPx - startPose.yPx)
      : null;
  session.update({ automatedInput: { throttle: 0, steer: 0, action: true } });
  collisions.reset();
  session.handle.resetTo({ xPx: start.x - 210, yPx: start.y, angleRad: 0 });
  await measure(1000);
  randomState = seed;
  session.update({ automatedInput: { throttle: 0.4, steer: 0, action: false } });
  impact(firstParagraph, false);
  window.__driveGpu = {};
  impact(firstSvg, true);
  impact(firstImage, true);
  impact(nativeImages[1], false, 0.25, 0.2);
  const imagePieces = (run: TextRun | undefined) =>
    run?.glyphs.flatMap((glyph) => glyph.fragments ?? []) ?? [];
  const nativeImageBurningAtStart = imagePieces(imageRuns()[0]).filter((piece) =>
    collisions.artworkFire.burning.has(piece),
  ).length;
  const nativeImageDetachedAtStart = imagePieces(imageRuns()[1]).filter(
    (piece) => piece.detached,
  ).length;
  const burningAtStart = collisions.artworkFire.burning.size;
  let peakBurning = burningAtStart;
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
  output.textContent = 'Measuring driving with burning artwork…';
  const fireScrollStart = window.scrollY;
  if (!traceIdle) console.timeStamp('JR_BENCHMARK_START');
  const fire = await measure(5000, () => {
    peakBurning = Math.max(peakBurning, collisions.artworkFire.burning.size);
  });
  if (!traceIdle) console.timeStamp('JR_BENCHMARK_END');
  const fireScrollEnd = window.scrollY;
  const fireGpuSamples = window.__driveGpu;
  window.__driveGpu = undefined;
  // Timer queries resolve asynchronously. Let the active renderer collect the final results.
  for (let index = 0; index < 3; index++) await nextFrame();
  session.update({ automatedInput: { throttle: 0, steer: 0, action: true } });
  const pose = session.handle.getPose();
  const result = {
    workloadValid: false,
    nativeImageArtworkSupported: false,
    zeroMissFrames: false,
    frameBudgetPass: false,
    pass: false,
    scenario: 'article with pushable text and burnable/breakable illustrations',
    paragraphCount,
    seed,
    pushableGlyphs,
    svgArtwork,
    nativeImages: nativeImages.length,
    nativeImagesAsArtwork,
    nativeImageBurningAtStart,
    nativeImageDetachedAtStart,
    detachedGlyphs: glyphs().filter((glyph) => glyph.detached).length,
    burningAtStart,
    peakBurning,
    burnedFragments: glyphs().reduce(
      (sum, glyph) =>
        sum + (glyph.fragments?.filter((piece) => (piece.burnAmount ?? 0) > 0).length ?? 0),
      0,
    ),
    drivingTravelPx,
    drivingScrollStart,
    drivingScrollEnd,
    fireTravelPx:
      pose && startPose ? Math.hypot(pose.xPx - startPose.xPx, pose.yPx - startPose.yPx) : null,
    fireScrollStart,
    fireScrollEnd,
    environment: {
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      gpuRenderer,
      userAgent: navigator.userAgent,
    },
    idle,
    driving: { ...driving, stages: drivingStages, counts: drivingCounts },
    fire: {
      ...fire,
      stages: window.__drivePerf,
      counts: window.__driveDrawCounts,
      gpuTimingSupported: window.__driveGpuSupported ?? false,
      gpu: gpuSummary(fireGpuSamples),
    },
  };
  result.workloadValid =
    pushableGlyphs > 1000 &&
    svgArtwork > 0 &&
    result.detachedGlyphs > 0 &&
    peakBurning > 0 &&
    nativeImageBurningAtStart > 0 &&
    nativeImageDetachedAtStart > 0 &&
    (result.drivingTravelPx ?? 0) > 50 &&
    (result.fireTravelPx ?? 0) > 50 &&
    driving.visible &&
    fire.visible &&
    idle.visible;
  result.nativeImageArtworkSupported = result.nativeImages === nativeImagesAsArtwork;
  result.zeroMissFrames = [idle, driving, fire].every((phase) => phase.missedFrames === 0);
  result.frameBudgetPass =
    result.workloadValid &&
    idle.fps >= 59.5 &&
    driving.fps >= 59.5 &&
    fire.fps >= 59.5 &&
    idle.p95Ms <= 17.2 &&
    driving.p95Ms <= 17.2 &&
    fire.p95Ms <= 17.2 &&
    idle.missedFrames <= 1 &&
    driving.missedFrames <= 1 &&
    fire.missedFrames <= 1 &&
    driving.cameraAttributeWrites <= 2 &&
    fire.cameraAttributeWrites <= 2;
  result.pass = result.frameBudgetPass && result.nativeImageArtworkSupported;
  output.textContent = JSON.stringify(result, null, 2);
  button.disabled = false;
});
import.meta.hot?.dispose(() => {
  session.dispose();
  Math.random = originalRandom;
});
