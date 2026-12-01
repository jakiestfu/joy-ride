import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ElectricalEffects,
  type ElectricalVehicleFrame,
} from '../packages/engine/src/rendering/weapons/electrical-effects';
test('electrical effects regressions', async () => {
  const effects = new ElectricalEffects();
  const idle: ElectricalVehicleFrame = {
    id: 'player',
    center: { x: 300, y: 300 },
    angle: 0,
    pixelsPerMetre: 28,
    lengthM: 4.4,
    widthM: 1.9,
    attractor: false,
    attractorRadiusM: 7,
    electrified: false,
    lightning: {
      phase: 'idle',
      charge: 0,
      target: null,
      dischargeAge: Infinity,
      dischargeId: 0,
      branches: [],
    },
  };
  const data = new Float32Array(8192 * 10);
  effects.step(1 / 60, [idle]);
  assert.equal(
    effects.stats.fields,
    0,
    'Idle driving must allocate no conductor graphs or GPU context',
  );
  assert.equal(effects.writeInstances(data), 0);
  const attracted = { ...idle, attractor: true };
  let attractorSparks = 0;
  for (let i = 0; i < 90; i++) effects.step(1 / 60, [attracted], () => attractorSparks++);
  const topology = effects.stats.nodes;
  assert(topology > 0 && topology <= 520);
  const count = effects.writeInstances(data),
    original = data.slice(0, count * 10);
  assert(count > 0, 'Attractor must have live simulated channels');
  let visibleArcs = 0,
    mistChannels = 0;
  for (let i = 0; i < count * 10; i += 10) {
    if (data[i + 7] === 0 && data[i + 5] > 0.06) visibleArcs++;
    if (data[i + 7] === 3 && data[i + 5] > 0.01) mistChannels++;
  }
  assert(
    visibleArcs > 0,
    'Attractor must retain a clearly visible electrical channel, rather than mist alone',
  );
  assert(mistChannels > 0, 'Inward wisps remain visible alongside the arcs');
  assert(attractorSparks > 0, 'Attractor reuses the shared electrical spark effect');
  effects.step(0, [{ ...attracted, center: { x: 430, y: 230 }, angle: 1.2 }]);
  assert.equal(effects.writeInstances(data), count);
  assert.equal(
    effects.stats.nodes,
    topology,
    'Moving a vehicle must reuse the same conductor lattice',
  );
  for (let i = 1; i < count; i++) {
    const k = i * 10;
    assert.equal(
      data[k],
      original[k],
      'Existing channels remain in the environment when the car moves/turns',
    );
    assert.equal(data[k + 1], original[k + 1]);
  }
  const enlarged = { ...attracted, attractorRadiusM: 10 };
  effects.step(0, [enlarged]);
  effects.writeInstances(data);
  assert.equal(data[4], 280, 'The atmospheric disk follows the configured influence radius');
  assert.equal(data[7], 5, 'The influence area is a soft volume, not a ring');
  const charging: ElectricalVehicleFrame = {
    ...idle,
    lightning: {
      phase: 'charging',
      charge: 0.8,
      target: { x: 540, y: 250 },
      dischargeAge: Infinity,
      dischargeId: 0,
      branches: [],
    },
  };
  for (let i = 0; i < 60; i++) effects.step(1 / 60, [charging]);
  const chargedNodes = effects.stats.nodes;
  assert.equal(
    effects.stats.fields,
    3,
    'Attractor, charging volume and target leader share a bounded cached set',
  );
  for (let i = 0; i < 30; i++)
    effects.step(1 / 60, [
      { ...charging, lightning: { ...charging.lightning, target: { x: 550 + i, y: 260 } } },
    ]);
  assert.equal(
    effects.stats.nodes,
    chargedNodes,
    'Tracking a target must not rebuild arc topology',
  );
  let sparks = 0;
  const discharged: ElectricalVehicleFrame = {
    ...charging,
    lightning: {
      ...charging.lightning,
      phase: 'discharged',
      charge: 1,
      dischargeAge: 0,
      dischargeId: 1,
      branches: [
        { x: 540, y: 250 },
        { x: 600, y: 210 },
        { x: 630, y: 280 },
      ],
    },
  };
  effects.step(1 / 60, [discharged], () => sparks++);
  assert(
    sparks >= 4,
    'The return stroke must reuse electrical sparks at the source and conducting contacts',
  );
  assert(
    effects.writeInstances(data) > 0,
    'Discharge must be visible on its first presentation frame',
  );
  for (const value of data) assert(Number.isFinite(value));
  const guard = new Float32Array(80).fill(77);
  assert(effects.writeInstances(guard, 2) <= 6);
  assert(
    guard.slice(0, 20).every((n) => n === 77),
    'Appending must preserve preceding GPU instances',
  );
  let shakes = 0;
  for (let i = 0; i < 12; i++)
    effects.step(
      1 / 60,
      [],
      () => sparks++,
      () => shakes++,
    );
  assert.equal(shakes, 1, 'A completed return stroke triggers one camera impulse');
  for (let i = 0; i < 32; i++) effects.step(1 / 60, [], undefined, () => shakes++);
  assert(
    effects.writeInstances(data) > 0,
    'The connected strike outlives the weapon presentation state',
  );
  assert.equal(shakes, 1, 'Afterglow must never repeat camera impulses');
  effects.step(1 / 60, [{ ...idle, electrified: true }]);
  assert.equal(effects.stats.fields, 4, 'Status effect supplies its own world-space conductor');
  for (let i = 0; i < 140; i++) effects.step(1 / 60, []);
  assert.equal(effects.stats.vehicles, 0, 'Inactive effects retire their CPU graphs');
  assert.equal(effects.active, false);
  for (let i = 0; i < 18; i++) effects.step(1 / 60, [{ ...attracted, id: `car-${i}` }]);
  assert(effects.stats.vehicles <= 8, 'Multiple vehicles must not grow an unbounded visual cache');
  effects.reset();
  assert.deepEqual(effects.stats, { vehicles: 0, fields: 0, nodes: 0, visible: 0 });
  effects.dispose();
  const wet = new ElectricalEffects();
  wet.step(1 / 60, [
    {
      ...idle,
      lightning: {
        phase: 'discharged',
        charge: 1,
        target: idle.center,
        dischargeAge: 0,
        dischargeId: 1,
        branches: [],
        paths: [[idle.center, { x: 400, y: 300 }, { x: 400, y: 500 }]],
      },
    },
  ]);
  const wetCount = wet.writeInstances(data);
  let reachedEnd = false;
  for (let j = 0; j < wetCount; j++) {
    const i = j * 10;
    for (const k of [0, 2]) {
      const x = data[i + k],
        y = data[i + k + 1];
      assert(
        Math.min(Math.abs(y - 300), Math.abs(x - 400)) < 12,
        'Conducted geometry must follow the wet bend rather than cutting across its dry interior',
      );
      if (y > 480) reachedEnd = true;
    }
  }
  assert(reachedEnd, 'The wet-path return stroke reaches its remote terminal immediately');
  wet.dispose();
  // A strike's illumination moves backwards along its frozen conductor, then persists
  // independently of the six-tenths-second weapon presentation and the moving emitter.
  const strikeOnly = new ElectricalEffects();
  const oneStrike = { ...discharged, lightning: { ...discharged.lightning, branches: [] } };
  strikeOnly.step(1 / 60, [oneStrike]);
  const firstCount = strikeOnly.writeInstances(data);
  const leader = data.slice(0, firstCount * 10);
  const dx = oneStrike.lightning.target!.x - oneStrike.center.x;
  const dy = oneStrike.lightning.target!.y - oneStrike.center.y;
  const span = Math.hypot(dx, dy);
  let branchingSegments = 0,
    lateral = 0;
  for (let i = 0; i < firstCount * 10; i += 10) {
    if (data[i + 7] === 1) branchingSegments++;
    if (data[i + 7] === 0)
      lateral = Math.max(
        lateral,
        Math.abs((data[i] - oneStrike.center.x) * dy - (data[i + 1] - oneStrike.center.y) * dx) /
          span,
      );
  }
  assert(branchingSegments > 12, 'A connected strike must have substantial forked topology');
  assert(
    lateral > span * 0.06,
    'The connected trunk must retain large-scale fractal deviation, rather than flattening into a straight beam',
  );
  let totalShakes = 0;
  for (let i = 0; i < 6; i++) strikeOnly.step(1 / 60, [], undefined, () => totalShakes++);
  assert.equal(strikeOnly.writeInstances(data), firstCount);
  for (let j = 0; j < firstCount; j++) {
    const i = j * 10;
    assert.equal(data[i], leader[i]);
    assert.equal(data[i + 1], leader[i + 1]);
    if (leader[i + 7] === 0 && leader[i + 8] < 0.5)
      assert(
        data[i + 5] > leader[i + 5] * 5,
        'The return stroke illuminates the leader back towards its source',
      );
  }
  for (let i = 0; i < 54; i++)
    strikeOnly.step(
      1 / 60,
      [{ ...idle, center: { x: 900, y: 900 }, angle: 2 }],
      undefined,
      () => totalShakes++,
    );
  assert.equal(
    strikeOnly.writeInstances(data),
    firstCount,
    'A connected path remains visible after ordinary channels expire',
  );
  for (let j = 0; j < firstCount; j++) {
    assert.equal(data[j * 10], leader[j * 10], 'Driving away cannot drag a connected strike');
    assert.equal(data[j * 10 + 1], leader[j * 10 + 1]);
  }
  assert.equal(totalShakes, 1);
  for (let i = 0; i < 36; i++) strikeOnly.step(1 / 60, []);
  assert.equal(
    strikeOnly.writeInstances(data),
    0,
    'Strike afterglow expires without leaking geometry',
  );
  strikeOnly.dispose();
  console.log(
    'Electrical VFX passed: lazy idle path, world-anchored channels, radius-driven mist, retained return strokes, shared sparks/shake, bounded batch append, world-space status, retirement and fleet budgets.',
  );
});
