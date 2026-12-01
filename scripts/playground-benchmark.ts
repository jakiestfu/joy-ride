import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';

type WorkCounts = Record<string, number>;
type AttributeValues = Record<string, string>;
type Measurement = {
  name: string;
  batch: number;
  samples: number;
  p50Ms: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
};

// This synthetic DOM excludes browser layout, paint and GPU work.
let counting = false;
let domWork: WorkCounts = {};
const recordWork = (name: string) => {
  if (counting) domWork[name] = (domWork[name] ?? 0) + 1;
};
function traceDom(operation: () => void): WorkCounts {
  domWork = {};
  counting = true;
  try {
    operation();
    return { ...domWork };
  } finally {
    counting = false;
  }
}
class TextNode {
  value: string;
  constructor(data: string) {
    this.value = data;
    recordWork('textNodesCreated');
  }
  get data() {
    recordWork('textDataReads');
    return this.value;
  }
  set data(value: string) {
    recordWork('textDataWrites');
    this.value = value;
  }
}
function traceRegistry(
  registry: {
    refresh: () => unknown;
    resolve: (...args: unknown[]) => unknown;
    compose: (...args: unknown[]) => unknown;
  },
  operation: () => void,
) {
  const work: Record<string, number> = { refreshCalls: 0, specResolutions: 0, compositionCalls: 0 };
  const restores = [];
  for (const [method, key] of [
    ['refresh', 'refreshCalls'],
    ['resolve', 'specResolutions'],
    ['compose', 'compositionCalls'],
  ] as const) {
    const original = registry[method];
    registry[method] = function (...args: unknown[]) {
      work[key]++;
      return original.apply(this, args);
    };
    restores.push(() => {
      registry[method] = original;
    });
  }
  try {
    const dom = traceDom(operation);
    return { methods: { ...work }, dom };
  } finally {
    for (const restore of restores) restore();
  }
}
class Style {
  values = new Map<string, { value: string; priority: string }>();
  getPropertyValue(name: string) {
    recordWork('styleReads');
    return this.values.get(name)?.value ?? '';
  }
  getPropertyPriority(name: string) {
    return this.values.get(name)?.priority ?? '';
  }
  setProperty(name: string, value: string, priority = '') {
    recordWork('styleWrites');
    this.values.set(name, { value, priority });
  }
  removeProperty(name: string) {
    this.values.delete(name);
  }
}
class Target extends EventTarget {
  values: Map<string, string>;
  classList: {
    contains: (token: string) => boolean;
    toggle: (token: string, enabled: boolean) => void;
  };
  children: Target[];
  childNodes: TextNode[];
  style: Style;
  isConnected: boolean;
  parentElement: Target | null;
  ownerDocument: { createTextNode: (data: string) => TextNode };
  constructor(attributes: AttributeValues = {}, children: Target[] = []) {
    super();
    this.values = new Map(Object.entries(attributes));
    this.classList = {
      contains: (token) => {
        recordWork('classReads');
        return (this.values.get('class') ?? '').split(/\s+/u).includes(token);
      },
      toggle: (token, enabled) => {
        recordWork('classWrites');
        const tokens = new Set((this.values.get('class') ?? '').split(/\s+/u).filter(Boolean));
        if (enabled) tokens.add(token);
        else tokens.delete(token);
        this.values.set('class', [...tokens].join(' '));
      },
    };
    this.children = children;
    this.childNodes = [new TextNode('original')];
    this.style = new Style();
    this.isConnected = true;
    this.parentElement = null;
    this.ownerDocument = { createTextNode: (data) => new TextNode(data) };
    for (const child of children) child.parentElement = this;
  }
  get attributes() {
    recordWork('attributeEnumerations');
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  get firstChild() {
    return this.childNodes[0];
  }
  getAttribute(name: string) {
    recordWork('attributeReads');
    return this.values.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    recordWork('attributeWrites');
    this.values.set(name, String(value));
  }
  removeAttribute(name: string) {
    this.values.delete(name);
  }
  replaceChildren(...children: TextNode[]) {
    recordWork('childrenReplaced');
    this.childNodes = children;
  }
  contains(target: Target) {
    for (let current: Target | null = target; current; current = current.parentElement) {
      if (current === this) return true;
    }
    return false;
  }
  matches(selector: string): boolean {
    recordWork('selectorMatches');
    return selector.split(',').some((part) => {
      const simple = part.trim();
      if (simple.startsWith('.'))
        return (this.values.get('class') ?? '').split(/\s+/).includes(simple.slice(1));
      if (simple.startsWith('#')) return this.values.get('id') === simple.slice(1);
      const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(simple);
      return attr
        ? this.values.has(attr[1]) &&
            (attr[2] === undefined || this.values.get(attr[1]) === attr[2])
        : false;
    });
  }
  querySelectorAll(selector: string): Target[] {
    recordWork('discoveryQueries');
    const matches: Target[] = [];
    const visit = (target: Target) => {
      for (const child of target.children) {
        recordWork('discoveryElementsVisited');
        if (child.matches(selector)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
  closest(selector: string): Target | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
}
class Observer {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  Element: Target,
  HTMLElement: Target,
  Node: Target,
  HTMLInputElement: class extends Target {},
  MutationObserver: Observer,
});
const option = (name: string, fallback: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const source = resolve('packages/engine/src');
const output = option('output', '');
const label = option('label', 'working-tree');
const checkBudgets = process.argv.includes('--check');
const samples = 31;
const warmup = 12;
function measure(name: string, operation: () => void, batch = 1): Measurement {
  for (let i = 0; i < warmup; i++) for (let j = 0; j < batch; j++) operation();
  const times: number[] = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    for (let j = 0; j < batch; j++) operation();
    times.push((performance.now() - start) / batch);
  }
  times.sort((a, b) => a - b);
  const p = (q: number) => times[Math.max(0, Math.ceil(times.length * q) - 1)];
  return {
    name,
    batch,
    samples,
    p50Ms: p(0.5),
    p95Ms: p(0.95),
    minMs: times[0],
    maxMs: times.at(-1)!,
  };
}
const vite = await createServer({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  ssr: {
    noExternal: [/^@joy-ride\//],
    resolve: { conditions: ['source', 'module', 'node', 'development|production'] },
  },
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, fs: { allow: [process.cwd(), source] } },
});
try {
  const load = (name: string) => vite.ssrLoadModule(`${source}/authoring/${name}.ts`);
  const { PlaygroundRegistry } = await load('bindings/registry');
  const { PlaygroundZones } = await load('interactions/zones');
  const { PlaygroundHud } = await load('bindings/hud');
  const { GameLoop } = await vite.ssrLoadModule(`${source}/game/game-loop.ts`);
  const { Simulation } = await vite.ssrLoadModule(`${source}/vehicle/simulation.ts`);
  const results = [];
  for (const count of [25, 250, 1000]) {
    // Mixed page: 1/5 zones, 1/5 HUD, remaining breakable artwork. Eight vehicles.
    const targets = Array.from(
      { length: count },
      (_, i) =>
        new Target({
          'data-jr-id': `object-${i}`,
          class: 'plaything',
          ...(i % 5 === 0
            ? {
                'data-jr-trigger': 'parking',
                'data-jr-trigger-vehicles': 'all',
                'data-jr-trigger-entered-class': 'is-entered',
                'data-jr-trigger-dwelling-class': 'is-dwelling',
                'data-jr-trigger-success-class': 'is-success',
              }
            : i % 5 === 1
              ? { 'data-jr-hud': 'speed' }
              : { 'data-jr-breakable': '' }),
        }),
    );
    const root = new Target({}, targets);
    globalThis.document = root as unknown as Document;
    const registry = new PlaygroundRegistry(root);
    const diagnostics: unknown[] = [];
    registry.onDiagnostic((value: unknown) => diagnostics.push(value));
    assert.equal(registry.objects.length, count);
    if (checkBudgets) {
      assert.equal(
        registry.objects,
        registry.objects,
        'unchanged cached reads must retain the collection',
      );
      assert(Object.isFrozen(registry.objects), 'cached collection must be immutable');
    }
    const binding = registry.bind('.plaything', { enabled: true });
    assert.equal(binding.objects.length, count);
    let sequence = 0;
    const work = {
      registryCached: {
        methods: {},
        dom: {},
        reads: 0,
        collectionReplacementsObserved: 0,
      } as ReturnType<typeof traceRegistry> & {
        reads?: number;
        collectionReplacementsObserved?: number;
      },
      registryDirty: { methods: {}, dom: {} } as ReturnType<typeof traceRegistry>,
      zoneTransitions: {} as WorkCounts,
      zoneSteadyState: {} as WorkCounts,
      hudInitial: {} as WorkCounts,
      hudUnchanged: { frames: 0, dom: {} } as { frames: number; dom: WorkCounts },
      hudChanged: { frames: 0, dom: {} } as { frames: number; dom: WorkCounts },
      combined: {} as WorkCounts,
    };
    let previousCollection = registry.objects,
      collectionReplacements = 0;
    work.registryCached = traceRegistry(registry, () => {
      for (let i = 0; i < 120; i++) {
        const collection = registry.objects;
        if (collection !== previousCollection) collectionReplacements++;
        previousCollection = collection;
      }
    });
    Object.assign(work.registryCached, {
      reads: 120,
      collectionReplacementsObserved: collectionReplacements,
    });
    assert.equal(
      work.registryCached.dom.discoveryQueries ?? 0,
      0,
      'cached reads must not discover DOM again',
    );
    if (checkBudgets)
      assert.equal(
        collectionReplacements,
        0,
        'unchanged registry reads must not replace the collection',
      );
    work.registryDirty = traceRegistry(registry, () => {
      root.dispatchEvent(new Event('change'));
      assert.equal(registry.objects.length, count);
    });
    assert(work.registryDirty.dom.discoveryQueries > 0, 'dirty registry must discover targets');
    assert(
      work.registryDirty.methods.specResolutions >= count,
      'dirty registry must resolve real object specs',
    );
    const measurements = [
      measure('registry.cold-discovery', () => {
        const fresh = new PlaygroundRegistry(root);
        assert.equal(fresh.objects.length, count);
        fresh.dispose();
      }),
      measure('registry.cached-read', () => assert.equal(registry.objects.length, count), 100),
      measure('registry.selector-reconcile', () => {
        root.dispatchEvent(new Event('change'));
        assert.equal(registry.objects.length, count);
      }),
    ];
    const boxes = new Map(
      targets.map((target, i) => [
        target,
        { center: { x: i * 40, y: 0 }, halfX: { x: 12, y: 0 }, halfY: { x: 0, y: 12 } },
      ]),
    );
    let geometryReads = 0;
    const liveZones = new PlaygroundZones(registry, (target: Target) => {
      geometryReads++;
      return boxes.get(target);
    });
    let qualified = 0;
    liveZones.onEvent((name: string) => {
      if (name === 'trigger:qualify') qualified++;
    });
    const vehicles = Array.from({ length: 8 }, (_, i) => ({
      id: `vehicle-${i}`,
      player: i === 0,
      position: { x: i * 200, y: 0 },
      speedMps: 0,
      angle: 0,
      lengthPx: 8,
      widthPx: 4,
    }));
    work.zoneTransitions = traceDom(() => {
      for (let i = 0; i < 40; i++) liveZones.step(vehicles, 1 / 60);
    });
    work.zoneSteadyState = {
      fixedSteps: 120,
      attributeReads: 0,
      attributeWrites: 0,
      classReads: 0,
      classWrites: 0,
      ...traceDom(() => {
        for (let i = 0; i < 120; i++) liveZones.step(vehicles, 1 / 60);
      }),
    };
    if (checkBudgets) {
      assert(
        work.zoneTransitions.classWrites > 0,
        'benchmark must exercise configured phase classes',
      );
      for (const metric of ['attributeReads', 'attributeWrites', 'classReads', 'classWrites'])
        assert.equal(
          work.zoneSteadyState[metric] ?? 0,
          0,
          `stable trigger phases must avoid ${metric}`,
        );
    }
    assert(
      qualified >= Math.min(8, count / 5),
      'benchmark must qualify every vehicle with an available zone',
    );
    measurements.push(
      measure('zones.eight-vehicles-fixed-step', () => liveZones.step(vehicles, 1 / 60), 10),
    );
    const hud = new PlaygroundHud(registry);
    const snapshot = {
      fps: 60,
      speedMps: 10 * 0.44704,
      rpm: 1800,
      gear: '2',
      health: 600,
      points: 25,
    };
    work.hudInitial = traceDom(() => hud.update(snapshot));
    assert.equal(work.hudInitial.textNodesCreated, count / 5);
    assert.equal(work.hudInitial.childrenReplaced, count / 5);
    assert.equal(targets[1].firstChild.data, '10');
    measurements.push(measure('hud.unchanged', () => hud.update(snapshot), 25));
    measurements.push(
      measure(
        'hud.changing',
        () => hud.update({ ...snapshot, speedMps: (++sequence % 100) * 0.44704 }),
        25,
      ),
    );
    hud.update(snapshot);
    work.hudUnchanged = {
      frames: 60,
      dom: traceDom(() => {
        for (let i = 0; i < 60; i++) hud.update(snapshot);
      }),
    };
    assert.equal(work.hudUnchanged.dom.textDataWrites ?? 0, 0, 'unchanged HUD must not write text');
    assert.equal(
      work.hudUnchanged.dom.childrenReplaced ?? 0,
      0,
      'unchanged HUD must not replace nodes',
    );
    assert.equal(
      work.hudUnchanged.dom.textNodesCreated ?? 0,
      0,
      'unchanged HUD must not allocate text nodes',
    );
    work.hudChanged = {
      frames: 60,
      dom: traceDom(() => {
        for (let i = 0; i < 60; i++) hud.update({ ...snapshot, speedMps: (11 + i) * 0.44704 });
      }),
    };
    assert.equal(
      work.hudChanged.dom.textDataWrites,
      (60 * count) / 5,
      'each changed metric writes exactly once',
    );
    assert.equal(
      work.hudChanged.dom.childrenReplaced ?? 0,
      0,
      'changed HUD must retain its text nodes',
    );
    assert.equal(
      work.hudChanged.dom.textNodesCreated ?? 0,
      0,
      'changed HUD must not allocate text nodes',
    );
    hud.update(snapshot);
    const simulations = vehicles.map((_, i) => {
      const simulation = new Simulation();
      simulation.body.position = { x: i * 5, y: 0 };
      return simulation;
    });
    const input = { throttle: 0.65, steer: 0.75, action: false };
    let steps = 0,
      presentations = 0,
      frameTime = 0;
    const geometryBeforeCombined = geometryReads;
    let physicsTicks = 0;
    const loop = new GameLoop(
      () => {
        liveZones.beginFrame();
        return true;
      },
      (seconds: number) => {
        steps++;
        for (const [i, simulation] of simulations.entries()) {
          simulation.tick(input, seconds);
          physicsTicks++;
          vehicles[i].position = {
            x: simulation.body.position.x * 40,
            y: -simulation.body.position.y * 40,
          };
          vehicles[i].speedMps = Math.hypot(simulation.body.velocity.x, simulation.body.velocity.y);
          vehicles[i].angle = -simulation.body.angle;
        }
        liveZones.step(vehicles, seconds);
      },
      () => {
        presentations++;
        assert.equal(registry.objects.length, count);
        hud.update({
          ...snapshot,
          speedMps: vehicles[0].speedMps,
        });
      },
    );
    loop.advance(0);
    measurements.push(
      measure(
        'combined.60hz-frame-two-120hz-steps',
        () => {
          frameTime += 1000 / 60;
          loop.advance(frameTime);
        },
        10,
      ),
    );
    assert(
      steps >= (presentations - 1) * 2 - 2 && steps <= (presentations - 1) * 2 + 2,
      'real GameLoop must execute two fixed steps per presentation',
    );
    assert(
      vehicles.every(
        (vehicle) => Number.isFinite(vehicle.position.x) && Number.isFinite(vehicle.position.y),
      ),
    );
    const combinedGeometryReads = geometryReads - geometryBeforeCombined;
    if (checkBudgets) {
      assert(
        combinedGeometryReads <= (presentations * count) / 5,
        'geometry must be measured at most once per zone/presentation, including two fixed steps',
      );
      assert(
        combinedGeometryReads >= ((presentations - 2) * count) / 5,
        'each new presentation must refresh live geometry',
      );
    }
    assert(vehicles[0].speedMps > 0.1, 'combined benchmark must move the simulated vehicles');
    work.combined = {
      physicsSteps: steps,
      physicsTicks,
      presentationCallbacks: presentations,
      renderCallbacks: presentations,
      zoneGeometryReads: combinedGeometryReads,
      zoneGeometryReadsWithoutFrameCache: (steps * count) / 5,
    };
    assert.equal(physicsTicks, steps * 8, 'all eight vehicles must tick each physics step');
    assert.equal(diagnostics.length, 0, JSON.stringify(diagnostics));
    results.push({
      objects: count,
      zones: count / 5,
      hud: count / 5,
      vehicles: 8,
      combinedClock: {
        steps,
        presentations,
        geometryReads: combinedGeometryReads,
        finalSpeedMps: vehicles[0].speedMps,
      },
      work,
      measurements,
    });
    hud.dispose();
    liveZones.dispose();
    binding.dispose();
    registry.dispose();
  }
  const sourceFiles = [
    'authoring/bindings/registry.ts',
    'authoring/interactions/zones.ts',
    'authoring/bindings/hud.ts',
    'authoring/config/schema.ts',
    'game/game-loop.ts',
    'vehicle/simulation.ts',
    'vehicle/presets.ts',
  ];
  const digest = createHash('sha256');
  for (const file of sourceFiles) digest.update(await readFile(`${source}/${file}`));
  const budgets: Record<string, Record<number, number>> = {
    combinedFrameP95Ms: { 25: 2, 250: 4, 1000: 12 },
    coldDiscoveryP95Ms: { 25: 10, 250: 40, 1000: 150 },
    dirtyReconcileP95Ms: { 25: 10, 250: 40, 1000: 150 },
  };
  if (checkBudgets)
    for (const result of results) {
      for (const [name, budget] of [
        ['combined.60hz-frame-two-120hz-steps', budgets.combinedFrameP95Ms[result.objects]],
        ['registry.cold-discovery', budgets.coldDiscoveryP95Ms[result.objects]],
        ['registry.selector-reconcile', budgets.dirtyReconcileP95Ms[result.objects]],
      ] as const) {
        const value = result.measurements.find((measurement) => measurement.name === name)!.p95Ms;
        assert(
          value <= budget,
          `${result.objects} objects ${name}: p95 ${value.toFixed(3)}ms exceeds ${budget}ms CPU budget`,
        );
      }
    }
  const report = {
    label,
    capturedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      cpu: cpus()[0]?.model,
      platform: process.platform,
      arch: process.arch,
    },
    sourceSha256: digest.digest('hex'),
    sourceFiles: [...sourceFiles],
    harnessSha256: createHash('sha256')
      .update(await readFile(new URL(import.meta.url)))
      .digest('hex'),
    method: {
      warmupBatches: warmup,
      samples,
      quantileMethod: 'nearest-rank',
      units: 'milliseconds per operation',
      hudInputSpeedUnit: 'mps',

      dom: 'synthetic; excludes layout/paint/GPU',
      thresholds: 'generous CPU regression gates for --check; not a rendered FPS guarantee',
      combinedWorkload:
        'real GameLoop: two 120Hz steps per 60Hz frame, eight Simulation.tick calls per step, zone detection, cached registry/HUD presentation; excludes DOM collision artwork and browser/GPU',
    },
    budgetChecks: checkBudgets ? 'passed' : 'not requested',
    budgets,
    results,
  };
  if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  if (checkBudgets) {
    for (const result of results) {
      const frame = result.measurements.find(
        (value) => value.name === 'combined.60hz-frame-two-120hz-steps',
      )!;
      console.log(
        `${result.objects} objects / 8 vehicles: combined CPU p50 ${frame.p50Ms.toFixed(3)}ms, p95 ${frame.p95Ms.toFixed(3)}ms, budget ${budgets.combinedFrameP95Ms[result.objects]}ms`,
      );
    }
    console.log(
      'Performance checks passed: real fixed-step clock/physics + registry/zones/HUD workloads; CPU budgets only.',
    );
  } else console.log(JSON.stringify(report, null, 2));
} finally {
  await vite.close();
}
