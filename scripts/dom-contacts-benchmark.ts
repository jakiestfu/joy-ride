import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';

type Point = { x: number; y: number };
type ContactResult = {
  objects: number;
  glyphs: number;
  fragments: number;
  samples: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  p95BudgetMs: number;
};

// Browser layout, glyph rasterization and GPU work belong to the browser benchmark.
const oldDocument = globalThis.document;
const source = resolve(new URL('../packages/engine/src', import.meta.url).pathname);
const outputPath = process.argv.slice(2).find((argument) => !argument.startsWith('--'));
globalThis.document = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
const vite = await createServer({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  ssr: {
    noExternal: [/^@joy-ride\//],
    resolve: { conditions: ['source', 'module', 'node', 'development|production'] },
  },
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false },
});
try {
  const [{ DomCollisions }, { Simulation }] = await Promise.all([
    vite.ssrLoadModule(`${source}/physics/dom-collisions.ts`),
    vite.ssrLoadModule(`${source}/vehicle/simulation.ts`),
  ]);
  const motion = (x: number, y: number) => ({
    base: { x, y, width: 5, height: 8 },
    ink: { x, y, width: 5, height: 8 },
    offset: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    angle: 0,
    spin: 0,
    detached: false,
    impactCooldown: 0,
  });
  const renderer = {
    documentScale: () => 28,
    documentPoint: (point: Point) => ({ x: point.x * 28, y: -point.y * 28 }),
    carVisualOffset: () => ({ x: 0, y: 0 }),
  };
  const mask = {
    lengthM: 4,
    widthM: 2,
    alpha: { columns: 10, rows: 5, solid: new Uint8Array(50).fill(1) },
  };
  const fixture = (count: number) => {
    const scene = new DomCollisions();
    scene.vehicleMask = () => mask;
    scene.runs = Array.from({ length: count }, (_, i) => ({
      kind: 'destructible',
      glyphs: Array.from({ length: 7 }, (_, j) => ({
        ...motion(10000 + i * 50 + j * 6, 10000),
        breakable: true,
        fragments: [motion(10000 + i * 50 + j * 6, 10000), motion(10000 + i * 50 + j * 6, 10008)],
      })),
    }));
    return scene;
  };
  const sim = new Simulation();
  sim.setMode('car');
  const results: ContactResult[] = [];
  for (const count of [25, 250, 1000]) {
    const scene = fixture(count);
    const step = () => {
      scene.stepVehicle(sim, renderer, false);
      scene.endStep(1 / 120);
    };
    for (let i = 0; i < 100; i++) step();
    const samples: number[] = [];
    for (let i = 0; i < 250; i++) {
      const start = performance.now();
      step();
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const budgetMs = count === 25 ? 1 : count === 250 ? 2 : 4;
    const result = {
      objects: count,
      glyphs: count * 7,
      fragments: count * 14,
      samples: samples.length,
      p50Ms: samples[124],
      p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
      maxMs: samples.at(-1)!,
      p95BudgetMs: budgetMs,
    };
    assert(
      result.p95Ms < budgetMs,
      `Contact/motion CPU scaling regression: ${count} objects exceeds its ${budgetMs} ms share of a 120 Hz step`,
    );
    results.push(result);
  }
  const scene = fixture(0);
  const near = motion(0, 0),
    far = motion(10000, 0);
  scene.runs = [{ kind: 'pushable', glyphs: [near, far] }];
  sim.body.velocity.x = 8;
  scene.stepVehicle(sim, renderer, false);
  assert(near.detached, 'broadphase retains nearby contacts');
  assert.equal(far.detached, false, 'distant lettering does not receive a contact impulse');
  const moved = motion(10000, 0);
  moved.detached = true;
  moved.offset.x = -10000;
  scene.runs = [{ kind: 'pushable', glyphs: [moved] }];
  scene.stepVehicle(sim, renderer, false);
  assert(
    moved.impactCooldown > 0,
    'detached lettering collides at its moved position, not its original glyph bounds',
  );
  const counted = fixture(250);
  const counters = {
    fragmentBoundsReads: 0,
    velocitySamples: 0,
    toughnessEvaluations: 0,
    vehicleMaskReads: 0,
  };
  const toughness = counted.toughness.bind(counted);
  counted.toughness = (...args: unknown[]) => {
    counters.toughnessEvaluations++;
    return toughness(...args);
  };
  counted.vehicleMask = () => {
    counters.vehicleMaskReads++;
    return mask;
  };
  for (const run of counted.runs)
    for (const glyph of run.glyphs)
      for (const piece of glyph.fragments) {
        const ink = piece.ink,
          velocity = piece.velocity;
        Object.defineProperty(piece, 'ink', {
          get() {
            counters.fragmentBoundsReads++;
            return ink;
          },
        });
        Object.defineProperty(piece, 'velocity', {
          get() {
            counters.velocitySamples++;
            return velocity;
          },
        });
      }
  counted.stepVehicle(sim, renderer, false);
  assert.equal(
    counters.fragmentBoundsReads,
    0,
    'distant artwork is rejected without per-fragment bounds tests',
  );
  assert.equal(
    counters.vehicleMaskReads,
    1,
    'the car silhouette is resolved once for a contact step',
  );
  assert.equal(
    counters.velocitySamples,
    0,
    'rejected distant bounds never sample relative velocity',
  );
  assert.equal(
    counters.toughnessEvaluations,
    0,
    'rejected distant bounds never look up material toughness',
  );
  const output = {
    scope: 'DOM collision and loose-letter CPU only; excludes layout/rasterization/GPU',
    node: process.version,
    quantileMethod: 'nearest-rank',
    source,
    budgetEnforced: true,
    operationCounters: {
      scope: 'one additional untimed contact step over 250 distant objects',
      ...counters,
    },
    results,
  };
  console.log(JSON.stringify(output, null, 2));
  if (outputPath) await writeFile(outputPath, JSON.stringify(output, null, 2));
} finally {
  if (oldDocument) globalThis.document = oldDocument;
  else Reflect.deleteProperty(globalThis, 'document');
  await vite.close();
}
