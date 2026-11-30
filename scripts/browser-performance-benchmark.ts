import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';

type Phase = {
  fps: number;
  p95Ms: number;
  seconds: { fps: number; missedFrames: number }[];
  stages: Record<string, { ms: number }>;
  counts: Record<string, number>;
  mutationCounts?: Record<string, number>;
};
type BenchmarkResult = {
  pass: boolean;
  fps?: number;
  p95FrameMs?: number;
  fire?: Phase;
  [metric: string]: unknown;
};
type ArticleResult = BenchmarkResult & { idle: Phase; driving: Phase; fire: Phase };
type Scenario = {
  name: string;
  fixture: string;
  result: string;
  button?: string;
  verify: (result: BenchmarkResult) => boolean;
};
type Layer = { layerId: string; backendNodeId?: number; width: number; height: number };
type ProfileNode = {
  id: number;
  callFrame: { url: string; functionName: string; lineNumber: number };
};
type Profile = { nodes: ProfileNode[]; startTime: number; endTime: number; samples: number[] };
type TraceEvent = {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  args?: { layerId?: string | number; name?: string; [key: string]: unknown };
};
type CdpResults = {
  'Runtime.evaluate': { exceptionDetails?: { text: string }; result: { value?: unknown } };
  'Profiler.stop': { profile: Profile };
  'IO.read': { data: string; base64Encoded?: boolean; eof?: boolean };
  'DOM.describeNode': { node: { nodeName: string; attributes?: string[] } };
} & Record<
  | 'Page.enable'
  | 'Page.navigate'
  | 'Emulation.setDeviceMetricsOverride'
  | 'Emulation.setCPUThrottlingRate'
  | 'LayerTree.enable'
  | 'LayerTree.disable'
  | 'Tracing.start'
  | 'Tracing.end'
  | 'Profiler.enable'
  | 'Profiler.setSamplingInterval'
  | 'Profiler.start'
  | 'IO.close',
  Record<string, unknown>
>;
type CdpMessage = {
  id?: number;
  method?: string;
  params?: { stream?: string; layers?: Layer[] };
  error?: { message: string };
  result?: unknown;
};

const option = (name: string) =>
  process.argv.find((argument) => argument.startsWith(`--${name}=`))?.split('=')[1];
const site = 'http://127.0.0.1:5173/';
const fixtureRoot = `${site}@fs/${process.cwd()}/packages/ui/tests/browser/fixtures/`;
const cases: Scenario[] = [
  {
    name: 'delayed entrance avoids hidden paint contact',
    fixture: 'initial-arrival-contact.html',
    result: '#result',
    verify: (result) =>
      result.waitingSteps === 0 && Number(result.drivingSteps) > 0 && Number(result.moved) > 20,
  },
  {
    name: 'deposited oil fire',
    fixture: 'oil-fire.html',
    button: 'Measure burning FPS',
    result: '#fire-benchmark',
    verify: (result) => Number(result.minimumBurningFields) >= 3,
  },
  {
    name: 'flaming breakable artwork',
    fixture: 'burning-breakable.html',
    button: 'Measure burning pieces',
    result: '#result',
    verify: (result) =>
      Number(result.fragments) >= 1000 &&
      Number(result.initialDetached) >= 1000 &&
      Number(result.initialBitmaps) >= 1000 &&
      Number(result.minimumBurning) >= 1000,
  },
  {
    name: 'clipped SVG paint while scrolling',
    fixture: 'clipped-paint-performance.html',
    button: 'Measure clipped SVG paint',
    result: '#result',
    verify: (result) =>
      Number(result.seeded) >= 10 &&
      result.geometryMeasuresDuringScroll === 0 &&
      result.seedDescriptorsDuringScroll === 0 &&
      Number(result.maxAuthoringMs) < 70 &&
      Number(result.averageMaskMs) < 10 &&
      Number(result.p95FrameMs) < 30 &&
      Boolean(result.svgHitMaskReused) &&
      Boolean(result.svgHitMaskInvalidated) &&
      Number(result.svgLiquidMaskBuilds) <= 12,
  },
];
const only = process.argv.find((argument) => argument.startsWith('--only='))?.slice(7);
if (only) cases.splice(0, cases.length, ...cases.filter((item) => item.fixture.startsWith(only)));
if (process.argv.includes('--article'))
  cases.splice(0, cases.length, {
    name: 'pushable article and burning artwork',
    fixture: `article-performance.html?window=${option('window') ?? 'fire'}${
      process.argv.includes('--diagnostic') ? '&diagnostic=1' : ''
    }`,
    button: 'Measure article',
    result: '#result',
    verify: (result) => Boolean(result.workloadValid) && Number(result.nativeImages) >= 2,
  });
if (process.argv.includes('--paint'))
  cases.splice(
    0,
    cases.length,
    ...['paint-donut', 'mixed-stress'].map((scenario) => ({
      name: `liquid ${scenario}`,
      fixture: `playground-performance.html?objects=25&scenario=${scenario}`,
      button: 'Measure 10 seconds',
      result: '[role="status"]',
      verify: (result: BenchmarkResult) => Boolean(result.valid),
    })),
  );
const chrome =
  process.env.JR_CHROME_PATH ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome');
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(
  read: () => T | Promise<T>,
  timeoutMs: number,
  intervalMs = 100,
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs} ms`);
}

const servesThisRepo = async () => {
  const response = await fetch(`${fixtureRoot}oil-fire.html`).catch(() => null);
  return response?.ok && (await response.text()).includes('oil-fire.tsx');
};
let vite: ViteDevServer | undefined;
const existing = await fetch(site).catch(() => null);
if (existing) {
  assert.ok(await servesThisRepo(), `Port 5173 must serve this repository: ${site}`);
} else {
  vite = await createServer({
    root: 'apps/site',
    configFile: 'apps/site/vite.config.ts',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
  });
  await vite.listen();
  await waitFor(servesThisRepo, 10000);
}
const directory = await mkdtemp(join(tmpdir(), 'jr-browser-benchmark-'));
const child = spawn(
  chrome,
  [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    // Software GPU: a pessimistic stand-in for a weak GPU, where fill and composition
    // costs show as GPU-process time. Compare runs with each other, not with hardware.
    ...(process.argv.includes('--swiftshader')
      ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${directory}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
let chromeError: Error | undefined;
let chromeStderr = '';
child.stderr?.on('data', (chunk) => {
  chromeStderr = (chromeStderr + chunk.toString()).slice(-16_384);
});
child.once('error', (error) => {
  chromeError = error;
});
let socket: WebSocket | undefined;
try {
  const port = await waitFor(async () => {
    if (chromeError) throw chromeError;
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(`Chrome exited before opening DevTools: ${chromeStderr}`);
    const file = await readFile(join(directory, 'DevToolsActivePort'), 'utf8').catch(() => '');
    return Number(file.split('\n')[0]) || null;
  }, 30000).catch((error) => {
    throw new Error(`Chrome failed to open DevTools: ${chromeStderr || error.message}`, {
      cause: error,
    });
  });
  const pages: { type: string; webSocketDebuggerUrl?: string }[] = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  const page = pages.find((item) => item.type === 'page');
  assert.ok(page?.webSocketDebuggerUrl, 'Chrome did not expose a page target');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  const connection = socket;
  await new Promise((resolve, reject) => {
    connection.addEventListener('open', resolve, { once: true });
    connection.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const pending = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (error: Error) => void }
  >();
  let traceStream: string | undefined;
  let layers: Layer[] = [];
  connection.addEventListener('message', ({ data }) => {
    const message: CdpMessage = JSON.parse(String(data));
    if (message.method === 'Tracing.tracingComplete') traceStream = message.params?.stream;
    if (message.method === 'LayerTree.layerTreeDidChange') layers = message.params?.layers ?? [];
    if (!message.id) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  const command = <M extends keyof CdpResults>(method: M, params: Record<string, unknown> = {}) =>
    new Promise<CdpResults[M]>((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve: (result) => resolve(result as CdpResults[M]), reject });
      connection.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async <T = unknown>(expression: string): Promise<T> => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value as T;
  };
  await command('Page.enable');
  const [viewportWidth, viewportHeight] = (option('viewport') ?? '1280x720').split('x').map(Number);
  const dpr = Number(option('dpr') ?? 1);
  // Stress options emulate denser displays, larger windows, and slower CPUs than
  // the reference machine. Defaults reproduce the regression gate.
  if (process.argv.includes('--article') || option('viewport') || option('dpr'))
    await command('Emulation.setDeviceMetricsOverride', {
      width: viewportWidth,
      height: viewportHeight,
      deviceScaleFactor: dpr,
      mobile: false,
    });
  if (option('cpu-throttle'))
    await command('Emulation.setCPUThrottlingRate', { rate: Number(option('cpu-throttle')) });
  for (const scenario of cases) {
    console.log(`Running browser benchmark: ${scenario.name}`);
    await command('Page.navigate', { url: `${fixtureRoot}${scenario.fixture}` });
    if (scenario.button)
      await waitFor(
        () =>
          evaluate(
            `[...document.querySelectorAll('button')].some(button => button.textContent === ${JSON.stringify(scenario.button)} && !button.disabled)`,
          ).catch(() => false),
        20000,
      );
    if (process.argv.includes('--trace')) {
      traceStream = undefined;
      await command('LayerTree.enable');
      await command('Tracing.start', {
        categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink,cc,gpu',
        transferMode: 'ReturnAsStream',
      });
    }
    if (process.argv.includes('--gpu')) await evaluate('window.__driveGpu = {}');
    if (process.argv.includes('--profile')) {
      await command('Profiler.enable');
      await command('Profiler.setSamplingInterval', { interval: 250 });
      await command('Profiler.start');
    }
    if (scenario.button)
      await evaluate(
        `[...document.querySelectorAll('button')].find(button => button.textContent === ${JSON.stringify(scenario.button)}).click()`,
      );
    let result: BenchmarkResult;
    try {
      result = await waitFor(
        async () => {
          const value = await evaluate<string>(
            `document.querySelector(${JSON.stringify(scenario.result)})?.textContent || ''`,
          ).catch(() => '');
          return value.startsWith('{') ? (JSON.parse(value) as BenchmarkResult) : null;
        },
        process.argv.includes('--article') ? 45000 : 30000,
        250,
      );
    } catch (error) {
      const state = await evaluate(
        `({ result: document.querySelector(${JSON.stringify(scenario.result)})?.textContent,
           status: document.querySelector('output')?.textContent })`,
      ).catch(() => null);
      throw new Error(
        `${scenario.name}: ${error instanceof Error ? error.message : String(error)}; fixture state: ${JSON.stringify(state)}`,
        {
          cause: error,
        },
      );
    }
    const article = result as ArticleResult;
    console.log(
      JSON.stringify(
        process.argv.includes('--article')
          ? {
              scenario: article.scenario,
              environment: article.environment,
              pushableGlyphs: article.pushableGlyphs,
              detachedGlyphs: article.detachedGlyphs,
              peakBurning: article.peakBurning,
              drivingTravelPx: article.drivingTravelPx,
              fireTravelPx: article.fireTravelPx,
              drivingScroll: [article.drivingScrollStart, article.drivingScrollEnd],
              fireScroll: [article.fireScrollStart, article.fireScrollEnd],
              nativeImages: article.nativeImages,
              nativeImagesAsArtwork: article.nativeImagesAsArtwork,
              nativeImageBurningAtStart: article.nativeImageBurningAtStart,
              nativeImageDetachedAtStart: article.nativeImageDetachedAtStart,
              idle: {
                ...article.idle,
                seconds: article.idle.seconds.map(({ fps, missedFrames }) => ({
                  fps,
                  missedFrames,
                })),
              },
              driving: {
                ...article.driving,
                stages: undefined,
                counts: undefined,
                seconds: article.driving.seconds.map(({ fps, missedFrames }) => ({
                  fps,
                  missedFrames,
                })),
              },
              fire: {
                ...article.fire,
                stages: undefined,
                counts: undefined,
                seconds: article.fire.seconds.map(({ fps, missedFrames }) => ({
                  fps,
                  missedFrames,
                })),
              },
              fireStages: Object.fromEntries(
                Object.entries(article.fire.stages)
                  .sort((a, b) => b[1].ms - a[1].ms)
                  .slice(0, 16),
              ),
              combustionPasses: article.fire.counts['gpu.combustion.passes'] ?? 0,
              fireCounts: Object.fromEntries(
                Object.entries(article.fire.counts)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 16),
              ),
              ...(process.argv.includes('--diagnostic')
                ? {
                    fireMutations: article.fire.mutationCounts,
                    drivingMutations: article.driving.mutationCounts,
                  }
                : {}),
              workloadValid: article.workloadValid,
              frameBudgetPass: article.frameBudgetPass,
              zeroMissFrames: article.zeroMissFrames,
              nativeImageArtworkSupported: article.nativeImageArtworkSupported,
              pass: article.pass,
            }
          : result,
        null,
        2,
      ),
    );
    if (process.argv.includes('--profile')) {
      const { profile } = await command('Profiler.stop');
      const profilePath = join(
        tmpdir(),
        `jr-${scenario.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.cpuprofile`,
      );
      await writeFile(profilePath, JSON.stringify(profile));
      const byId = new Map(profile.nodes.map((node) => [node.id, node]));
      const self = new Map<string, number>();
      const interval = (profile.endTime - profile.startTime) / profile.samples.length / 1000;
      for (const id of profile.samples) {
        const node = byId.get(id);
        assert.ok(node, `Missing profile node ${id}`);
        const { callFrame } = node;
        const file = callFrame.url.split('/').slice(-2).join('/').split('?')[0];
        const key = `${callFrame.functionName || '(anonymous)'} ${file}:${callFrame.lineNumber + 1}`;
        self.set(key, (self.get(key) ?? 0) + interval);
      }
      const total = profile.samples.length * interval;
      console.log(
        JSON.stringify(
          {
            profile: profilePath,
            profileMs: Math.round(total),
            selfTime: [...self]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 45)
              .map(
                ([name, ms]) =>
                  `${ms.toFixed(0).padStart(6)} ms ${((ms / total) * 100).toFixed(1).padStart(5)}%  ${name}`,
              ),
          },
          null,
          2,
        ),
      );
    }
    if (process.argv.includes('--gpu') && !process.argv.includes('--article')) {
      await sleep(100);
      const gpu = await evaluate(`(() => {
        const groups = window.__driveGpu ?? {};
        return {
          supported: window.__driveGpuSupported ?? false,
          stages: Object.fromEntries(Object.entries(groups).map(([name, value]) => {
            const sorted = [...value.samples].sort((a, b) => a - b);
            return [name, {
              count: value.count,
              averageMs: value.ms / value.count,
              p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)],
              maxMs: value.max,
            }];
          })),
        };
      })()`);
      console.log(JSON.stringify({ gpu }, null, 2));
    }
    if (process.argv.includes('--trace')) {
      await command('Tracing.end');
      await waitFor(() => traceStream, 10000);
      let trace = '';
      while (true) {
        const chunk = await command('IO.read', { handle: traceStream, size: 4 * 1024 * 1024 });
        trace += chunk.base64Encoded ? Buffer.from(chunk.data, 'base64').toString() : chunk.data;
        if (chunk.eof) break;
      }
      await command('IO.close', { handle: traceStream });
      const slug = scenario.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
      const path = join(tmpdir(), `jr-${slug}-trace.json`);
      await writeFile(path, trace);
      const events: TraceEvent[] = JSON.parse(trace).traceEvents;
      const stamps = events.filter((event) =>
        JSON.stringify(event.args ?? {}).includes('JR_BENCHMARK_'),
      );
      const start = stamps.find((event) =>
        JSON.stringify(event.args).includes('JR_BENCHMARK_START'),
      )?.ts;
      const end = stamps.find((event) =>
        JSON.stringify(event.args).includes('JR_BENCHMARK_END'),
      )?.ts;
      const totals = new Map<string, { count: number; ms: number; maxMs: number }>();
      const updatedLayerIds = new Set(
        events
          .filter((event) => event.name === 'UpdateLayer' && event.args?.layerId)
          .map((event) => String(event.args?.layerId)),
      );
      const layerOwners = await Promise.all(
        layers
          .filter((layer) => updatedLayerIds.has(layer.layerId))
          .map(async (layer) => {
            const node = layer.backendNodeId
              ? await command('DOM.describeNode', { backendNodeId: layer.backendNodeId }).catch(
                  () => null,
                )
              : null;
            return {
              layerId: layer.layerId,
              width: layer.width,
              height: layer.height,
              nodeName: node?.node?.nodeName ?? null,
              attributes: node?.node?.attributes ?? [],
            };
          }),
      );
      for (const event of events) {
        if (
          event.ph !== 'X' ||
          !event.dur ||
          (start && event.ts < start) ||
          (end && event.ts > end)
        )
          continue;
        const item = totals.get(event.name) ?? { count: 0, ms: 0, maxMs: 0 };
        item.count++;
        item.ms += event.dur / 1000;
        item.maxMs = Math.max(item.maxMs, event.dur / 1000);
        totals.set(event.name, item);
      }
      // Busy time per browser thread: the union of each thread's task intervals inside the
      // measurement window, so nested events are not double counted. CPU throttling slows
      // only the page's main thread; GPU, raster, and compositor time appears here.
      const threadNames = new Map(
        events
          .filter((event) => event.name === 'thread_name')
          .map((event) => [`${event.pid}:${event.tid}`, event.args?.name ?? '']),
      );
      const intervals = new Map<string, [number, number][]>();
      let frames = 0;
      for (const event of events) {
        if ((start && event.ts < start) || (end && event.ts > end)) continue;
        const name = threadNames.get(`${event.pid}:${event.tid}`) ?? '';
        // Fixtures run their own animation callbacks; count main frames, not callbacks.
        if (
          event.name === 'ProxyMain::BeginMainFrame' &&
          event.ph === 'X' &&
          name === 'CrRendererMain'
        )
          frames++;
        if (event.ph !== 'X' || !event.dur) continue;
        const group = name.startsWith('CompositorTileWorker') ? 'CompositorTileWorker' : name;
        if (
          ![
            'CrRendererMain',
            'CrGpuMain',
            'VizCompositorThread',
            'Compositor',
            'CompositorTileWorker',
          ].includes(group)
        )
          continue;
        const list = intervals.get(group) ?? [];
        list.push([event.ts, event.ts + event.dur]);
        intervals.set(group, list);
      }
      const threadBusyMsPerFrame = Object.fromEntries(
        [...intervals].map(([group, list]) => {
          list.sort((a, b) => a[0] - b[0]);
          let busy = 0,
            [from, to] = list[0];
          for (const [a, b] of list.slice(1))
            if (a > to) {
              busy += to - from;
              [from, to] = [a, b];
            } else to = Math.max(to, b);
          busy += to - from;
          return [group, Number((busy / 1000 / Math.max(1, frames)).toFixed(3))];
        }),
      );
      console.log(
        JSON.stringify({
          trace: path,
          measurementMarkersFound: Boolean(start && end),
          frames,
          threadBusyMsPerFrame,
          updatedLayers: layerOwners,
          expensiveEvents: [...totals].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25),
        }),
      );
      await command('LayerTree.disable');
    }
    assert.ok(scenario.verify(result), `${scenario.name} did not sustain its intended load`);
    assert.ok(
      result.pass,
      `${scenario.name}: ${JSON.stringify({ fps: result.fps ?? result.fire?.fps, p95FrameMs: result.p95FrameMs ?? result.fire?.p95Ms })}`,
    );
  }
} finally {
  socket?.close();
  if (child.pid && child.exitCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  }
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await vite?.close();
}
