import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ElectricitySimulation,
  electricityContains,
  type ElectricityDomain,
  type ElectricityDischarge,
} from '../packages/engine/src/rendering/weapons/electricity';
test('electricity regressions', async () => {
  const circle = (r: number, n = 64) =>
    Array.from({ length: n }, (_, i) => ({
      x: 250 + Math.cos((i / n) * Math.PI * 2) * r,
      y: 250 + Math.sin((i / n) * Math.PI * 2) * r,
    }));
  const domains: ElectricityDomain[] = [
    {
      shape: { kind: 'point', center: { x: 250, y: 250 }, radius: 180 },
      sources: [{ x: 250, y: 250 }],
      targets: circle(170, 8),
    },
    {
      shape: {
        kind: 'surface',
        points: [
          { x: 20, y: 20 },
          { x: 500, y: 20 },
          { x: 500, y: 400 },
          { x: 20, y: 400 },
        ],
        holes: [
          [
            { x: 220, y: 130 },
            { x: 280, y: 130 },
            { x: 280, y: 280 },
            { x: 220, y: 280 },
          ],
        ],
      },
      sources: [{ x: 50, y: 200 }],
      targets: [{ x: 470, y: 200 }],
    },
    {
      shape: {
        kind: 'path',
        points: [
          { x: 30, y: 200 },
          { x: 140, y: 50 },
          { x: 270, y: 310 },
          { x: 480, y: 200 },
        ],
        width: 55,
      },
      sources: [{ x: 30, y: 200 }],
      targets: [{ x: 480, y: 200 }],
    },
    {
      shape: { kind: 'path', points: circle(170), width: 35, closed: true },
      sources: [{ x: 420, y: 250 }],
      targets: [{ x: 80, y: 250 }],
    },
  ];
  const output = new Float32Array(8192 * 10);
  let discharges = 0,
    branches = 0,
    maxCost = 0,
    totalCost = 0;
  for (const domain of domains) {
    const sim = new ElectricitySimulation(domain, {
      seed: 74,
      maxNodes: 1400,
      branching: 0.9,
      strikesPerSecond: 10,
    });
    sim.onDischarge = (event: ElectricityDischarge) => {
      discharges++;
      assert.ok(event.segments.length > 0 && event.segments.length <= 700);
      assert.ok(
        Math.hypot(event.target.x - domain.targets[0].x, event.target.y - domain.targets[0].y) <
          30 || domain.targets.length > 1,
        'trunk reaches a terminal',
      );
      for (const s of event.segments) {
        if (s.branch) branches++;
        for (let j = 0; j <= 20; j++)
          assert.ok(
            electricityContains(domain.shape, {
              x: s.start.x + ((s.end.x - s.start.x) * j) / 20,
              y: s.start.y + ((s.end.y - s.start.y) * j) / 20,
            }),
            `channels cannot leave ${domain.shape.kind}: ${JSON.stringify(s)} at ${j}/20`,
          );
        assert.ok(s.length > 0 && s.energy > 0 && Number.isFinite(s.distance));
      }
    };
    for (let frame = 0; frame < 240; frame++) {
      const start = performance.now();
      sim.step(1 / 60);
      totalCost += performance.now() - start;
      maxCost = Math.max(maxCost, performance.now() - start);
      const count = sim.writeInstances(output);
      assert.ok(count <= 8192 && sim.stats.nodes <= 1400 && sim.stats.strokes <= 10);
      assert.ok(output.subarray(0, count * 10).every(Number.isFinite));
    }
    const nodes = sim.stats.nodes;
    sim.setElectrodes(domain.targets, domain.sources);
    assert.equal(sim.stats.nodes, nodes, 'moving electrodes must reuse the lattice');
    sim.configure({ strikesPerSecond: 0 });
    for (let i = 0; i < 30; i++) sim.step(0.05);
    assert.equal(sim.writeInstances(output), 0, 'channels expire without new discharges');
    sim.reset();
    assert.equal(sim.stats.segments, 0);
    sim.dispose();
    sim.step(0.1);
    assert.equal(sim.writeInstances(output), 0);
  }
  assert.ok(discharges > 60 && branches > 100);
  const barrier: ElectricityDomain = {
    shape: {
      kind: 'surface',
      points: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 200 },
        { x: 0, y: 200 },
      ],
      holes: [
        [
          { x: 180, y: -1 },
          { x: 220, y: -1 },
          { x: 220, y: 201 },
          { x: 180, y: 201 },
        ],
      ],
    },
    sources: [{ x: 20, y: 100 }],
    targets: [{ x: 380, y: 100 }],
  };
  const disconnected = new ElectricitySimulation(barrier);
  for (let i = 0; i < 120; i++) disconnected.step(1 / 60);
  assert.equal(disconnected.stats.segments, 0, 'disconnected conductors never bridge a gap');
  const a = new ElectricitySimulation(domains[1], { seed: 998 }),
    b = new ElectricitySimulation(domains[1], { seed: 998 });
  for (let i = 0; i < 20; i++) {
    a.step(1 / 60);
    b.step(1 / 60);
  }
  const x = new Float32Array(81920),
    y = new Float32Array(81920);
  assert.equal(a.writeInstances(x), b.writeInstances(y));
  assert.deepEqual(x, y, 'seeded fields and pulses are reproducible');
  const batch = new Float32Array(81920).fill(-1);
  const firstCount = a.writeInstances(batch);
  const secondCount = b.writeInstances(batch, firstCount);
  assert.equal(secondCount, firstCount, 'a second field can append to the same GPU batch');
  assert.deepEqual(
    batch.slice(0, firstCount * 10),
    batch.slice(firstCount * 10, (firstCount + secondCount) * 10),
  );
  assert.equal(
    batch[(firstCount + secondCount) * 10],
    -1,
    'batch appends preserve unused buffer capacity',
  );
  assert.ok(a.writeInstances(new Float32Array(10)) <= 1, 'small host buffers remain bounded');
  const manual = new ElectricitySimulation(domains[0], { strikesPerSecond: 0 });
  manual.step(0.033);
  assert.equal(manual.writeInstances(output), 0, 'manual fields do not auto-emit');
  manual.discharge(999);
  assert.equal(manual.stats.strokes, 4, 'manual pulse channel count is capped');
  manual.step(0.033);
  assert.ok(
    manual.writeInstances(output) > 0,
    'manual pulses animate with automatic emission disabled',
  );
  manual.dispose();
  manual.discharge();
  assert.equal(manual.stats.strokes, 0);
  // Temporal behavior is the contract: grow, retain and move; never swap whole states.
  const continuous = new ElectricitySimulation(domains[0], {
    seed: 902,
    strikesPerSecond: 0,
    branching: 0.7,
  });
  let completed = false,
    emissions = 0;
  continuous.onDischarge = () => {
    completed = true;
  };
  continuous.onEmission = (e) => {
    emissions++;
    assert.ok(electricityContains(domains[0].shape, e.point));
  };
  continuous.discharge();
  assert.equal(continuous.stats.segments, 0, 'birth contains a leader seed, not a complete bolt');
  continuous.step(1 / 120);
  const young = continuous.stats.segments;
  for (let i = 0; i < 35; i++) continuous.step(1 / 120);
  assert.ok(
    completed && continuous.stats.segments > young,
    'the live leader must advance and connect over simulation steps',
  );
  assert.ok(
    continuous.stats.ionizedNodes > 0 && emissions > 0,
    'live channels retain ionization and shed particles',
  );
  const before = new Float32Array(81920),
    after = new Float32Array(81920);
  const n = continuous.writeInstances(before);
  continuous.step(1 / 120);
  continuous.writeInstances(after);
  let moved = 0;
  for (let i = 0; i < Math.min(n, 20); i++) {
    const delta = Math.hypot(
      before[i * 10] - after[i * 10],
      before[i * 10 + 1] - after[i * 10 + 1],
    );
    if (delta > 1e-5) moved++;
    assert.ok(delta < 1, 'persistent channel vertices cannot teleport between states');
    assert.ok(
      Math.abs(before[i * 10 + 5] - after[i * 10 + 5]) < 0.12,
      'current evolves continuously instead of whole-channel flashes',
    );
  }
  assert.ok(moved > 0, 'retained channels move under integrated forces');
  const f30 = new ElectricitySimulation(domains[0], { seed: 27, strikesPerSecond: 0 }),
    f60 = new ElectricitySimulation(domains[0], { seed: 27, strikesPerSecond: 0 });
  f30.discharge();
  f60.discharge();
  for (let i = 0; i < 10; i++) f30.step(1 / 30);
  for (let i = 0; i < 20; i++) f60.step(1 / 60);
  f30.writeInstances(before);
  f60.writeInstances(after);
  assert.deepEqual(before, after, 'fixed-step channel dynamics are frame-rate independent');
  const corona = new ElectricitySimulation(domains[0], {
    seed: 29,
    strikesPerSecond: 0,
    corona: 1,
    branching: 1,
  });
  corona.discharge(2);
  for (let i = 0; i < 48; i++) corona.step(1 / 120);
  const cloudCount = corona.writeInstances(output);
  let plumes = 0;
  for (let i = 0; i < cloudCount; i++) if (output[i * 10 + 7] === 4) plumes++;
  assert.ok(
    plumes > 0 && plumes <= 128,
    'diffusing ionization supplies bounded density plumes, not a decorative ring',
  );
  corona.reset();
  assert.equal(
    corona.writeInstances(output),
    0,
    'reset clears both channels and diffuse field charge',
  );
  a.step(NaN);
  a.step(Infinity);
  assert.ok(x.every(Number.isFinite));
  console.log(
    `Electricity passed: ${discharges} discharges, ${branches} branch segments; points, masked surfaces, paths, rings, dry gaps, deterministic topology, electrode reuse, expiry and bounded output. Simulation average ${(totalCost / 960).toFixed(2)} ms/frame; max ${maxCost.toFixed(2)} ms (CPU only).`,
  );
});
