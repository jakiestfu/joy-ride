import { test } from 'vitest';
import assert from 'node:assert/strict';
test('vehicle slots regressions', async () => {
  const entities = [];
  try {
    const [
      { VehicleEntity },
      { Simulation },
      { readControls, movementKeys },
      { availableVehicleTools },
      { defineLiquid },
      { validateVehicleSlotPatch, defaultVehicleSlots },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/input/keyboard.ts'),
      import('../packages/engine/src/vehicle/tools.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/vehicle/slots.ts'),
    ]);
    const neutral = { throttle: 0, steer: 0, action: false };
    const create = (id = `car-${entities.length}`) => {
      const sim = new Simulation();
      sim.setMode('car');
      const entity = new VehicleEntity(id, sim);
      entities.push(entity);
      return entity;
    };
    const frame = (entity, input = {}, seconds = 0.1, policy) => {
      entity.setControls({ ...neutral, ...input }, 'player', policy);
      entity.step(seconds, null);
      return entity.liquidEmissions(seconds);
    };
    const quantities = (emissions) =>
      emissions.map(({ slot, liquid, amount }) => ({
        slot,
        liquid,
        amount: Math.round(amount * 1e9) / 1e9,
      }));
    const raw = readControls(new Set(['Digit2', 'Digit9']));
    assert.deepEqual(raw.slots, [2, 9]);
    assert.equal(
      raw.machineGun,
      undefined,
      'physical digits cannot leak their former default action',
    );
    assert.ok(movementKeys.has('Digit9'), 'all numbered actions participate in input ownership');
    assert.equal(defaultVehicleSlots[1].liquid, 'oil');
    const custom = create();
    custom.slots = {
      2: { action: 'eject', liquid: 'mud', rate: 3 },
      7: { action: 'eject', liquid: 'paint', rate: 2 },
    };
    assert.deepEqual(
      quantities(frame(custom, { slots: [2, 7] })),
      [
        { slot: 2, liquid: 'mud', amount: 0.3 },
        { slot: 7, liquid: 'paint', amount: 0.2 },
      ],
      'simultaneous emitters retain distinct material and rate',
    );
    assert.equal(
      !!custom.sim.lastInput.machineGun,
      false,
      'reassigning slot 2 removes its default gun action',
    );
    const mappedTools = availableVehicleTools(custom.slots);
    assert.deepEqual(
      mappedTools.find(({ id }) => id === 'eject').keys,
      ['1', '2', '7'],
      'tool help follows reassigned slots',
    );
    assert.deepEqual(
      mappedTools.find(({ id }) => id === 'machineGun').keys,
      [],
      'no key is advertised for an unassigned action',
    );
    const compacted = create();
    compacted.slots = { 3: false };
    assert.deepEqual(
      availableVehicleTools(compacted.slots).find(({ id }) => id === 'rocket').keys,
      ['3'],
      'removing a slot closes the gap in displayed shortcuts',
    );
    frame(compacted, { slots: [3] });
    assert.equal(compacted.sim.lastInput.rocket, true, 'the compacted key runs the next tool');
    assert.equal(!!compacted.sim.lastInput.flamethrower, false);
    const changingPolicy = create();
    frame(changingPolicy, { slots: [2], boost: true }, 0.1, { toolsEnabled: false });
    assert.equal(changingPolicy.sim.lastInput.machineGun, false);
    assert.equal(changingPolicy.sim.lastInput.boost, true, 'Disabling tools preserves boost');
    const boostOnly = create();
    boostOnly.slots = { 9: { action: 'boost' } };
    frame(boostOnly, {}, 0.1, { toolsEnabled: false });
    frame(boostOnly, { slots: [1] }, 0.1, { toolsEnabled: false });
    assert.equal(
      boostOnly.sim.lastInput.boost,
      true,
      'Custom boost bindings work with tools disabled',
    );
    assert.equal(boostOnly.sim.lastInput.machineGun, false);
    assert.deepEqual(
      availableVehicleTools(boostOnly.slots, false).map(({ id, keys }) => ({ id, keys })),
      [{ id: 'boost', keys: ['Shift', '1'] }],
    );
    frame(changingPolicy, {}, 0.1, { toolsEnabled: true });
    frame(changingPolicy, { slots: [2] }, 0.1, { toolsEnabled: true });
    assert.equal(changingPolicy.sim.lastInput.machineGun, true);
    for (const action of ['machineGun', 'flamethrower', 'rocket', 'ghost', 'attractor', 'boost']) {
      const entity = create();
      entity.slots = { 9: { action } };
      frame(entity, { slots: [8], throttle: 1 });
      assert.equal(
        entity.sim.lastInput[action],
        true,
        `the next consecutive slot dispatches ${action}`,
      );
    }
    const tapped = create();
    tapped.slots = { 9: { action: 'eject', liquid: 'mud', activation: 'tap', amount: 0.9 } };
    assert.equal(frame(tapped, { slots: [8] })[0].amount, 0.9);
    assert.equal(
      frame(tapped, { slots: [8] }).length,
      0,
      'tap activation does not repeat while held',
    );
    frame(tapped);
    assert.equal(frame(tapped, { slots: [8] }).length, 1, 'release rearms tap activation');
    assert.equal(
      frame(tapped, { slotPresses: [8] }).length,
      1,
      'a short physical tap survives between fixed steps',
    );
    const commands = create();
    commands.slots = { 7: { action: 'eject', liquid: 'water', rate: 2, amount: 0.8 }, 8: false };
    assert.equal(commands.useSlot(7), true);
    assert.equal(
      frame(commands)[0].amount,
      0.8,
      'an explicit useSlot tap emits a dose independent of frame duration',
    );
    assert.equal(frame(commands).length, 0, 'JS tap is consumed once');
    commands.startSlot(7);
    assert.equal(frame(commands)[0].amount, 0.2);
    commands.stopSlot(7);
    assert.equal(frame(commands).length, 0);
    assert.equal(commands.useSlot(8), false, 'disabled assignments report no activation');
    commands.startSlot(7);
    commands.stopSlot(7);
    assert.equal(frame(commands)[0].amount, 0.8, 'a short JS press survives between fixed steps');
    for (const number of [0, 10, 1.5, NaN]) assert.throws(() => commands.startSlot(number));
    const heldPress = create();
    assert.equal(
      quantities(frame(heldPress, { slots: [1], slotPresses: [1] }))[0].amount,
      0.6,
      'a physical down event accompanying a held key does not add an extra tap dose',
    );
    const policy = create();
    policy.slots = {
      7: { action: 'machineGun' },
      8: { action: 'ghost' },
      9: { action: 'eject', liquid: 'water' },
    };
    frame(policy, { slots: [1, 2, 3], boost: true }, 0.1, { toolsEnabled: false });
    assert.equal(policy.sim.lastInput.machineGun, false);
    assert.equal(policy.sim.lastInput.ghost, false);
    assert.equal(policy.liquidEmissions(0.1).length, 0);
    frame(policy, {}, 0.1, { toolsEnabled: true });
    frame(policy, { slots: [7, 8, 9] });
    assert.equal(policy.sim.lastInput.ghost, true);
    assert.equal(policy.sim.lastInput.machineGun, false);
    assert.equal(policy.liquidEmissions(0.1).length, 0, 'active ghost suspends emission');
    const unlimited = create();
    unlimited.slots = { 9: { action: 'eject', liquid: 'oil', rate: 600 } };
    for (let i = 0; i < 10; i++)
      assert.equal(
        frame(unlimited, { slots: [8] }, 1)[0].amount,
        600,
        'continuous emission has no reserve',
      );
    const ink = defineLiquid('slots-test-ink', { base: 'paint', color: '#5271ff' });
    const saved = create('checkpoint');
    saved.slots = {
      7: { action: 'eject', liquid: ink.kind },
      9: { action: 'eject', liquid: 'mud', activation: 'tap' },
    };
    saved.startSlot(7);
    saved.useSlot(8);
    const checkpoint = saved.captureState();
    const restored = create('checkpoint');
    restored.restoreState(checkpoint);
    assert.deepEqual(
      quantities(frame(restored)),
      quantities(frame(saved)),
      'checkpoint restores custom material, held commands, and pending pulses',
    );
    assert.equal(
      frame(restored).some(({ slot }) => slot === 8),
      false,
      'restored pulse does not fire twice',
    );
    const beforeInvalid = restored.slots;
    assert.throws(() => {
      restored.slots = { 9: { action: 'eject', liquid: 'missing-material' } };
    });
    assert.equal(
      restored.slots,
      beforeInvalid,
      'invalid assignment leaves live configuration untouched',
    );
    restored.sim.car.damage(100000);
    restored.synchronizeLifecycle();
    restored.restoreHealth();
    assert.equal(frame(restored).length, 0, 'vehicle destruction cancels held JS commands');
    const scripted = create();
    scripted.slots = custom.slots;
    scripted.setControls({ ...neutral, slots: [2, 7] }, 'scripted');
    scripted.step(0.1, null);
    assert.deepEqual(
      quantities(scripted.liquidEmissions(0.1)),
      quantities(frame(custom, { slots: [2, 7] })),
      'Scripted and player input share action resolution',
    );
    for (const invalid of [
      { 0: { action: 'rocket' } },
      { 9: { action: 'eject' } },
      { 9: { action: 'rocket', liquid: 'oil' } },
      { 9: { action: 'eject', liquid: 'oil', rate: NaN } },
    ])
      assert.throws(() => validateVehicleSlotPatch(invalid));
    console.log(
      'Vehicle slots passed: reassignment, 1–9 inputs, tap/hold, concurrent materials, action policy, quantity reserves, scripted-input parity, and checkpoints.',
    );
  } finally {
    for (const entity of entities) entity.dispose();
  }
});
