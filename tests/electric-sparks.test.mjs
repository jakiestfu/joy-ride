import { test } from 'vitest';
import assert from 'node:assert/strict';
test('electric sparks regressions', async () => {
  {
    const { Sparks } = await import('../packages/engine/src/rendering/weapons/sparks.ts');
    const origin = { x: 100, y: 100 },
      direction = { x: 1, y: 0 };
    const sparks = new Sparks(() => 0.5);
    assert.deepEqual(sparks.captureState().electricalPalette, {
      color: [0.14, 0.64, 1],
      corona: [0.28, 0.13, 1],
    });
    for (const strength of [0, -1, Infinity, NaN])
      assert.equal(sparks.electric(origin, direction, strength), 0);
    assert.equal(sparks.electric({ x: NaN, y: 0 }, direction), 0);
    assert.equal(sparks.electric(origin, { x: Infinity, y: 0 }), 0);
    assert.equal(sparks.count, 0, 'Invalid emission input must not pollute the shared pool');
    const emitted = sparks.electric(origin, direction);
    const initial = sparks.captureState();
    assert.equal(sparks.count, emitted);
    assert.ok(emitted >= 3 && emitted <= 18);
    assert.ok(initial.particles.every((p) => p.kind === 4 && p.life >= 0.06 && p.life <= 0.22));
    sparks.step(0.02);
    const advanced = sparks.captureState();
    assert.ok(
      advanced.particles.every((p) => p.point.x > origin.x && p.point.y === origin.y),
      'A horizontal electrical needle must travel without gravity or ember buoyancy',
    );
    assert.ok(
      advanced.particles[0].velocity.x < initial.particles[0].velocity.x * 0.9,
      'Electrical fragments must lose speed rapidly',
    );
    assert.notDeepEqual(
      advanced.particles[0].previous,
      advanced.particles[0].point,
      'CPU movement must provide distinct streak endpoints',
    );
    sparks.restoreState(initial);
    sparks.step(0.02);
    assert.deepEqual(
      sparks.captureState(),
      advanced,
      'Checkpoint replay must retain electrical physics',
    );
    initial.particles[0].point.x = -999;
    initial.electricalPalette.color[0] = 0;
    assert.notEqual(
      sparks.captureState().particles[0].point.x,
      -999,
      'Checkpoint data must be isolated',
    );
    assert.equal(sparks.captureState().electricalPalette.color[0], 0.14);
    sparks.setElectricalPalette({ color: [2, -1, NaN], corona: [0.4, 0.1, 1] });
    assert.deepEqual(
      sparks.captureState().electricalPalette,
      {
        color: [1, 0, 1],
        corona: [0.4, 0.1, 1],
      },
      'Electrical palettes must bound valid channels and retain defaults for nonfinite ones',
    );
    const legacy = new Sparks(() => 0.5),
      recolored = new Sparks(() => 0.5);
    recolored.setElectricalPalette({ color: [1, 0, 1], corona: [1, 0.2, 0] });
    const impact = {
      point: origin,
      velocity: { x: 360, y: 0 },
      normal: { x: -1, y: 0 },
      pixelsPerMeter: 30,
    };
    for (const system of [legacy, recolored]) {
      system.emit(impact);
      system.emitExplosion(origin, direction, 30);
      system.emitFireAt(origin, 10, 0.1, 10);
    }
    assert.deepEqual(
      new Set(legacy.captureState().particles.map((p) => p.kind)),
      new Set([0, 3, 1, 2]),
    );
    assert.deepEqual(
      legacy.captureState().particles,
      recolored.captureState().particles,
      'Electrical palette changes must not alter legacy particles or their random sequence',
    );
    for (let frame = 0; frame < 8; frame++) {
      legacy.step(1 / 60);
      recolored.step(1 / 60);
    }
    assert.deepEqual(
      legacy.captureState().particles,
      recolored.captureState().particles,
      'Metal sparks, explosion fragments, flashes and GPU embers must keep their existing motion',
    );
    const curling = new Sparks(() => 0.8);
    curling.electric(origin, direction);
    const before = curling.captureState().particles[0].velocity;
    curling.step(0.04);
    const after = curling.captureState().particles[0].velocity;
    assert.ok(
      before.x * after.y - before.y * after.x > 0,
      'A seeded side curl must rotate electrical needles rather than add vertical buoyancy',
    );
    const collision = new Sparks(() => 0.5);
    collision.electric({ x: 95, y: 100 }, direction);
    collision.step(0.05, { walls: [{ x: 100, y: 0, width: 2, height: 200 }] });
    assert.ok(
      collision.captureState().particles.every((p) => p.point.x < 100),
      'Electrical fragments must reuse the shared swept thin-wall collision',
    );
    for (let i = 0; i < 100; i++) sparks.electric(origin, { x: 0, y: 0 }, 3);
    assert.equal(sparks.count, 360, 'Electrical emitters share the existing bounded particle pool');
    assert.ok(
      sparks.captureState().particles.every((p) => Number.isFinite(p.velocity.x + p.velocity.y)),
    );
    for (let frame = 0; frame < 6; frame++) sparks.step(0.05);
    assert.equal(
      sparks.count,
      0,
      'Electrical particles must expire within 220ms of simulation time',
    );
    sparks.electric(origin, direction);
    sparks.setEnabled(false);
    assert.equal(sparks.count, 0);
    assert.equal(sparks.electric(origin, direction), 0);
    sparks.setEnabled(true);
    assert.ok(sparks.electric(origin, direction) > 0);
    sparks.reset();
    assert.equal(sparks.count, 0);
    let disposals = 0;
    sparks.gpu = {
      dispose() {
        disposals++;
      },
    };
    sparks.dispose();
    sparks.dispose();
    assert.equal(disposals, 1, 'Repeated disposal must release the owned shared GPU renderer once');
    console.log(
      'Electrical sparks passed: legacy isolation, blue/violet defaults, palette validation, checkpoints, thin-wall collision, curl without buoyancy, fast drag, lifetime, shared cap and disposal.',
    );
  }
});
