const params = new URLSearchParams(location.search);
const count = Number(params.get('objects') ?? 250);
if (![25, 250, 1000].includes(count)) throw new Error('Choose 25, 250, or 1000 objects');
const scenario = params.get('scenario') ?? 'objects';
if (!['objects', 'paint-donut', 'mixed-stress'].includes(scenario))
  throw new Error('Choose objects, paint-donut, or mixed-stress');
const warmupMs = Math.max(1000, Number(params.get('warmupMs') ?? 10000));
const measureMs = Math.max(1000, Number(params.get('measureMs') ?? 10000));
const profileMethods = (params.get('profile') ?? (scenario === 'paint-donut' ? '0' : '1')) === '1';
const collectStages = (params.get('stages') ?? (scenario === 'paint-donut' ? '0' : '1')) === '1';
const field = document.querySelector<HTMLElement>('main')!;
for (let i = 0; i < count; i++) {
  const target = document.createElement('div');
  target.setAttribute(
    i % 5 === 0 ? 'data-jr-trigger' : i % 5 === 1 ? 'data-jr-hud' : 'data-jr-breakable',
    i % 5 === 0 ? 'parking' : i % 5 === 1 ? 'speed' : '',
  );
  target.textContent = i % 5 === 1 ? 'speed' : `item ${i}`;
  field.append(target);
}
if (scenario !== 'objects') {
  const target = document.querySelector<HTMLElement>('#drive-target')!;
  const liquidCount = scenario === 'mixed-stress' ? 16 : 8;
  for (let index = 0; index < liquidCount; index++) {
    const angle = (index * Math.PI * 2) / liquidCount;
    const puddle = document.createElement('div');
    const kind =
      scenario === 'mixed-stress' ? ['paint', 'oil', 'water', 'mud'][index % 4] : 'paint';
    puddle.setAttribute('data-jr-liquid', kind);
    puddle.className = 'donut-puddle';
    const orbit = scenario === 'mixed-stress' ? (index % 2 ? 115 : 145) : 145;
    puddle.style.left = `calc(65% + ${40 + Math.cos(angle) * orbit - 77}px)`;
    puddle.style.top = `calc(60% + ${40 + Math.sin(angle) * orbit - 54}px)`;
    puddle.style.background = ['#e03139', '#2f9e44', '#1971c2', '#e67700'][index % 4];
    target.after(puddle);
  }
}
let profiling = false;
let measuring = false;
let stateEvents = 0;
const statePresented = () => {
  if (measuring) stateEvents++;
};
const profile = new Map<string, number[]>();
if (profileMethods) {
  const modules = await Promise.all([
    import('../../../packages/engine/src/game/game-world.ts'),
    import('../../../packages/engine/src/physics/dom-collisions.ts'),
    import('../../../packages/engine/src/rendering/renderer.ts'),
    import('../../../packages/engine/src/authoring/bindings/registry.ts'),
    import('../../../packages/engine/src/authoring/interactions/zones.ts'),
    import('../../../packages/browser/src/page/page-playground.ts'),
    import('../../../packages/engine/src/rendering/fluid/ground-liquids.ts'),
    import('../../../packages/engine/src/rendering/fluid/liquid-shape-field.ts'),
  ]);
  const groups: [{ name: string; prototype: object }, string[]][] = [
    [modules[0].GameWorld, ['step', 'present']],
    [
      modules[1].DomCollisions,
      [
        'stepVehicle',
        'step',
        'draw',
        'measure',
        'endStep',
        'measureFragments',
        'firstProjectileHit',
        'scan',
        'reconcile',
        'syncBurnGrid',
        'advanceBurn',
        'stepElementLiquids',
      ],
    ],
    [
      modules[2].Renderer,
      ['advanceEffects', 'render', 'stepFluid', 'stepFlameFluid', 'drawVehicleAndWeapons'],
    ],
    [modules[3].PlaygroundRegistry, ['refresh']],
    [modules[4].PlaygroundZones, ['step']],
    [modules[5].PagePlayground, ['sync', 'step', 'present']],
    [modules[6].GroundLiquids, ['step', 'draw', 'splatter', 'igniteAt']],
    [modules[7].LiquidShapeField, ['step', 'drag', 'spray', 'present']],
  ];
  for (const [Class, names] of groups)
    for (const name of names) {
      const methods = Class.prototype as Record<string, (...args: unknown[]) => unknown>;
      const original = methods[name];
      if (typeof original !== 'function') continue;
      const key = `${Class.name}.${name}`;
      methods[name] = function (...args: unknown[]) {
        if (!profiling) return original.apply(this, args);
        const start = performance.now();
        try {
          return original.apply(this, args);
        } finally {
          const samples = profile.get(key) ?? [];
          samples.push(performance.now() - start);
          profile.set(key, samples);
        }
      };
    }
}
const api = (await import('../../../packages/embed/src/index.tsx')).default;
const ride = api.mount({
  game: { masterVolume: 0, idleSound: false, quality: 'medium', viewportWalls: true },
});
await ride.ready;
ride.on('state:change', statePresented);
const button = document.querySelector<HTMLButtonElement>('#measure')!;
const status = document.querySelector<HTMLElement>('[role="status"]')!;
document.querySelector<HTMLHeadingElement>('h1')!.textContent =
  `Playground performance · ${scenario} · ${count} objects`;
button.textContent = `Measure ${measureMs / 1000} seconds`;
button.disabled = false;
status.textContent = 'Ready to measure';
button.addEventListener('click', () => {
  button.disabled = true;
  profile.clear();
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
  stateEvents = 0;
  const heapBefore = performance.memory?.usedJSHeapSize ?? null;
  let heapPeak = heapBefore;
  let heapWarmup: number | null = null;
  let lastHeapSample = 0;
  ride.reset();
  const car = ride.player!;
  const before = car.state.position;
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyA', bubbles: true }));
  status.textContent = `Warming for ${warmupMs / 1000} seconds; measuring for ${measureMs / 1000} seconds…`;
  const frames: number[] = [],
    warmupFrames: number[] = [],
    longTasks: number[] = [];
  let stayedVisible = document.visibilityState === 'visible';
  const visibilityChanged = () => {
    stayedVisible &&= document.visibilityState === 'visible';
  };
  document.addEventListener('visibilitychange', visibilityChanged);
  let first: number | undefined,
    last: number | undefined,
    previousFrame: number | undefined,
    start: number | undefined;
  let warmupTimings: Window['__drivePerf'], warmupCounts: Window['__driveDrawCounts'];
  let measuredPosition: typeof before | undefined, lastPosition: typeof before | undefined;
  let pathLengthPx = 0,
    warmupContacts = 0;
  const observer = new PerformanceObserver((list) => {
    if (start !== undefined) for (const entry of list.getEntries()) longTasks.push(entry.duration);
  });
  let longTaskSupported = true;
  try {
    observer.observe({ type: 'longtask' });
  } catch {
    longTaskSupported = false;
  }
  const sample = (now: number) => {
    first ??= now;
    if (start === undefined && previousFrame !== undefined) warmupFrames.push(now - previousFrame);
    previousFrame = now;
    const contacts = window.__drivePerf?.['liquid.drag']?.count ?? 0;
    if (now - lastHeapSample > 1000) {
      lastHeapSample = now;
      const used = performance.memory?.usedJSHeapSize;
      if (used != null) heapPeak = Math.max(heapPeak ?? 0, used);
    }
    const paintReady = start !== undefined || scenario === 'objects' || contacts >= 300;
    if (now - first >= warmupMs && paintReady) {
      start ??= now;
      if (now === start) {
        console.timeStamp('JR_BENCHMARK_START');
        warmupContacts = contacts;
        heapWarmup = performance.memory?.usedJSHeapSize ?? null;
        warmupTimings = window.__drivePerf ?? {};
        warmupCounts = window.__driveDrawCounts ?? {};
        window.__drivePerf = collectStages ? {} : undefined;
        window.__driveDrawCounts = collectStages ? {} : undefined;
      }
      measuredPosition ??= car.state.position;
      const position = car.state.position;
      if (lastPosition)
        pathLengthPx += Math.hypot(position.x - lastPosition.x, position.y - lastPosition.y);
      lastPosition = position;
      measuring = true;
      profiling = profileMethods;
      if (last !== undefined) frames.push(now - last);
      last = now;
      if (now - start >= measureMs) {
        console.timeStamp('JR_BENCHMARK_END');
        observer.disconnect();
        profiling = false;
        measuring = false;
        document.removeEventListener('visibilitychange', visibilityChanged);
        const sorted = [...frames].sort((a, b) => a - b);
        const p = (q: number) => sorted[Math.floor((sorted.length - 1) * q)];
        const elapsed = frames.reduce((a, b) => a + b, 0);
        const warmupSorted = [...warmupFrames].sort((a, b) => a - b);
        const warmupElapsed = warmupFrames.reduce((a, b) => a + b, 0);
        const state = car.state;
        const canvases: HTMLCanvasElement[] = [];
        const collectCanvases = (root: ParentNode) => {
          canvases.push(...root.querySelectorAll<HTMLCanvasElement>('canvas'));
          for (const element of root.querySelectorAll('*'))
            if (element.shadowRoot) collectCanvases(element.shadowRoot);
        };
        collectCanvases(document);
        const movedDuringSamplePx = Math.hypot(
          state.position.x - measuredPosition.x,
          state.position.y - measuredPosition.y,
        );
        const result = {
          pass: false,
          scenario,
          profileMethods,
          collectStages,
          capturedAt: new Date().toISOString(),
          objects: count,
          zones: count / 5,
          hud: count / 5,
          viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
          canvases: canvases.map((canvas) => ({
            width: canvas.width,
            height: canvas.height,
          })),
          canvasBackingBytes: canvases.reduce(
            (bytes, canvas) => bytes + canvas.width * canvas.height * 4,
            0,
          ),
          heapBytes: {
            before: heapBefore,
            afterWarmup: heapWarmup,
            afterMeasure: performance.memory?.usedJSHeapSize ?? null,
            peak: heapPeak,
          },
          liquidElements: document.querySelectorAll('[data-jr-liquid]').length,
          liquidTextVehicleTiles: document.querySelectorAll('[data-jr-liquid-text-vehicle]').length,
          quality: ride.settings.game.quality,
          visibility: document.visibilityState,
          stayedVisible,
          warmupMs,
          actualWarmupMs: start - first,
          warmupContacts,
          warmupFrameMs: {
            fps: (warmupFrames.length * 1000) / warmupElapsed,
            p95: warmupSorted[Math.floor((warmupSorted.length - 1) * 0.95)],
            max: warmupSorted.at(-1),
          },
          warmupTimings,
          warmupCounts,
          elapsedMs: elapsed,
          frames: frames.length,
          fps: (frames.length * 1000) / elapsed,
          frameMs: { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: sorted.at(-1) },
          framesOver16_7Ms: frames.filter((v) => v > 16.7).length,
          framesOver33_3Ms: frames.filter((v) => v > 33.3).length,
          framesOver50Ms: frames.filter((v) => v > 50).length,
          timingInterrupted: (sorted.at(-1) ?? 0) > 1000,
          longTaskSupported,
          longTasks: longTasks.length,
          longestTaskMs: Math.max(0, ...longTasks),
          speedMps: state.speedMps,
          motionActive: Math.abs(state.speedMps) > 0.1,
          stateEvents,
          movedDuringSamplePx,
          pathLengthPx,
          valid:
            stateEvents > 1 && pathLengthPx > 10 && stayedVisible && (sorted.at(-1) ?? 0) <= 1000,
          distanceFromStartPx: Math.hypot(state.position.x - before.x, state.position.y - before.y),
          userAgent: navigator.userAgent,
          methodTimings: [...profile]
            .map(([name, values]) => {
              const sorted = [...values].sort((a, b) => a - b);
              const totalMs = values.reduce((a, b) => a + b, 0);
              return {
                name,
                calls: values.length,
                totalMs,
                meanMs: totalMs / values.length,
                p95Ms: sorted[Math.floor((sorted.length - 1) * 0.95)],
                maxMs: sorted.at(-1),
              };
            })
            .sort((a, b) => b.totalMs - a.totalMs),
          driveTimings: window.__drivePerf ?? {},
          driveCounts: window.__driveDrawCounts ?? {},
        };
        if (scenario !== 'objects')
          result.valid &&=
            warmupContacts >= 300 &&
            result.liquidTextVehicleTiles === 0 &&
            (!collectStages ||
              (result.driveTimings['liquid.drag']?.count ?? 0) >= (measureMs / 1000) * 20);
        result.pass = result.valid && result.fps >= 59.5 && result.frameMs.p95 < 20;
        window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
        window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyA', bubbles: true }));
        status.textContent = JSON.stringify(result, null, 2);
        button.disabled = false;
        return;
      }
    }
    if (now - first > 60000 && !start) {
      observer.disconnect();
      window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
      window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyA', bubbles: true }));
      status.textContent = 'Invalid benchmark: the tire path never reached enough paint.';
      button.disabled = false;
      return;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
});
window.addEventListener('pagehide', () => ride.dispose(), { once: true });
