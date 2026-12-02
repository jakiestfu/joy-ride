import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('page playground regressions', async () => {
  class Target extends EventTarget {
    isConnected = true;
    querySelectorAll() {
      return [];
    }
    matches() {
      return false;
    }
    contains(target) {
      return this === target;
    }
    getBoundingClientRect() {
      return { left: 280, top: 140, width: 0, height: 0 };
    }
  }
  Object.entries({
    Element: Target,
    HTMLElement: Target,
    Node: Target,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    window: { scrollX: 0, scrollY: 0, innerWidth: 1000, innerHeight: 800 },
  }).forEach(([key, value]) => vi.stubGlobal(key, value));
  const root = new Target();
  vi.stubGlobal('document', root);
  {
    const [
      { PagePlayground },
      { Simulation },
      { VehicleEntity },
      { vehiclePresets },
      { GameEvents },
      { liquidKind },
      { defaultVehicleSlots },
      { Debris },
    ] = await Promise.all([
      import('../packages/browser/src/page/page-playground.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/game/game-events.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/vehicle/slots.ts'),
      import('../packages/engine/src/effects/debris.ts'),
    ]);
    const entities = new Map();
    const controls = new Map();
    const participants = new Map();
    const objects = [];
    const diagnostics = [];
    let resets = 0;
    const objectResets = [];
    const pickupMask = {
      alpha: { columns: 1, rows: 1, solid: new Uint8Array([1]) },
      lengthM: 4,
      widthM: 2,
    };
    const maskRequests = [];
    const registry = {
      root,
      definitions: {},
      get objects() {
        return objects;
      },
      subscribe() {
        return () => {};
      },
      report(error) {
        diagnostics.push(error);
      },
      vehicleOptions() {
        return { appearance: 'auto', slots: defaultVehicleSlots };
      },
      resolveVehicle(name) {
        const preset = Object.values(vehiclePresets).find((preset) => preset.id === name);
        if (!preset) throw new Error(`Unknown vehicle ${name}`);
        return preset;
      },
      resolveLiquid: liquidKind,
      liquidName: (name) => name,
      vehicleName: (name) => name,
      update(target, patch) {
        const index = objects.findIndex((object) => object.target === target);
        objects[index] = { ...objects[index], spec: { ...objects[index].spec, ...patch } };
      },
      get(target) {
        return objects.find((object) => object.target === target);
      },
      captureState() {
        return {};
      },
      restoreState() {},
    };
    const renderer = {
      debris: new Debris(),
      documentPoint: (point) => ({ x: point.x * 28, y: -point.y * 28 }),
      worldFromDocument: (point) => ({ x: point.x / 28, y: -point.y / 28 }),
      viewportFromDocument: (point) => ({ ...point }),
      documentFromViewport: (point) => ({ ...point }),
      virtualOffset: () => ({ x: 0, y: 0 }),
      documentScale: () => 28,
      fadeEffects() {},
      addLiquid() {},
      ejectLiquid() {},
    };
    const world = {
      renderer,
      resetScene() {
        this.collisions.reset();
        for (const vehicle of entities.values()) vehicle.restoreHealth();
      },
      events: new GameEvents(),
      collisions: {
        vehicleMask(preset, damage) {
          maskRequests.push({ preset, damage });
          return pickupMask;
        },
        resetObject(id) {
          objectResets.push(id);
          return true;
        },
        reset() {
          resets++;
        },
      },
      get playerVehicle() {
        return [...entities.values()].find((vehicle) => vehicle.controlSource === 'player') ?? null;
      },
      get focusVehicle() {
        return this.playerVehicle ?? [...entities.values()][0] ?? null;
      },
      get vehicles() {
        return [...entities.values()];
      },
      getVehicle(id) {
        return entities.get(id);
      },
      spawnVehicle({ id, sim, control }) {
        if (entities.has(id)) throw new Error('Duplicate ID');
        if (control.kind === 'player' && this.playerVehicle) throw new Error('Duplicate player');
        const vehicle = new VehicleEntity(id, sim);
        vehicle.controlSource = control.kind === 'player' ? 'player' : 'scripted';
        entities.set(id, vehicle);
        controls.set(id, control);
        return vehicle;
      },
      setVehicleControl(id, control) {
        const vehicle = entities.get(id);
        if (!vehicle) return false;
        if (control.kind === 'player' && this.playerVehicle && this.playerVehicle !== vehicle)
          return false;
        vehicle.controlSource = control.kind === 'player' ? 'player' : 'scripted';
        controls.set(id, control);
        return true;
      },
      configureVehicle(id, changes) {
        const vehicle = entities.get(id);
        if (!vehicle) return false;
        if (changes.control && !this.setVehicleControl(id, changes.control)) return false;
        if (changes.preset) vehicle.setPreset(changes.preset);
        if (changes.appearance !== undefined) vehicle.appearance = changes.appearance;
        if (changes.slots !== undefined) vehicle.slots = changes.slots;
        return true;
      },
      removeVehicle(id) {
        const vehicle = entities.get(id);
        if (!vehicle) return false;
        entities.delete(id);
        controls.delete(id);
        vehicle.dispose();
        return true;
      },
      registerStateParticipant(name, participant) {
        if (participants.has(name)) throw new Error('Duplicate participant');
        participants.set(name, participant);
        return () => participants.delete(name);
      },
    };
    const primary = new Simulation();
    primary.setMode('car');
    world.spawnVehicle({ id: 'player', sim: primary, control: { kind: 'player' } });
    const scene = new PagePlayground(registry, world);
    assert(participants.has('registry'));
    assert(participants.has('zones'));
    assert.throws(
      () => scene.spawnVehicle({ vehicle: 'mazda-mx5-nd-2019', driver: 'player' }),
      /does not support driver/,
    );
    assert.equal(entities.size, 1, 'failed player spawn leaves the world untouched');
    let changedVehicle;
    const observeChange = (event) => {
      changedVehicle = event.detail.vehicle;
    };
    root.addEventListener('joyride:vehicle:change', observeChange);
    const car = scene.spawnVehicle({ vehicle: 'mazda-mx5-nd-2019', at: { xPx: 280, yPx: 140 } });
    assert.equal('driver' in car.state, false, 'parked vehicles expose no driver mode');
    assert.equal(changedVehicle.id, car.id, 'vehicle changes identify the stable entity');
    assert.deepEqual(
      changedVehicle.position,
      { x: 280, y: 140 },
      'spawn notifications observe committed placement',
    );
    root.removeEventListener('joyride:vehicle:change', observeChange);
    assert.deepEqual(
      car.state.position,
      { x: 280, y: 140 },
      'browser position snapshots use document pixels',
    );
    assert(Object.isFrozen(car.state.position));
    const beforePickup = structuredClone(entities.get(car.id).sim.body.velocity);
    car.pickupEffect({ color: '#349dff', angle: Math.PI / 2, velocity: 24 });
    assert.equal(entities.get(car.id).pickupEffect.active[0].angle, Math.PI / 2);
    assert.deepEqual(
      entities.get(car.id).sim.body.velocity,
      beforePickup,
      'scripted shimmer leaves driving physics unchanged',
    );
    const entity = entities.get(car.id),
      oldPreset = entity.sim.car.preset,
      oldControl = controls.get(car.id);
    assert.throws(
      () =>
        car.update({
          vehicle: 'porsche-911-997',
          slots: { 1: { action: 'eject', liquid: 'missing' } },
        }),
      /Unknown liquid/,
    );
    assert.equal(entity.sim.car.preset, oldPreset);
    assert.equal(controls.get(car.id), oldControl, 'invalid material leaves controls untouched');
    car.update({ vehicle: 'porsche-911-997' });
    car.update({ appearance: 'light' });
    car.update({ slots: { 1: { action: 'eject', liquid: 'mud' } } });
    const saved = entity.captureState();
    car.update({ slots: { 1: { action: 'eject', liquid: 'paint' } } });
    entity.restoreState(saved);
    car.update({ appearance: 'dark' });
    assert.equal(
      entity.slots[1].liquid,
      'mud',
      'patches derive from current checkpoint state rather than a stale closure',
    );
    car.update({ slots: { 1: { action: 'rocket' } } });
    assert.equal(entity.slots[1].action, 'rocket');
    assert.equal(
      'liquid' in entity.slots[1],
      false,
      'changing a slot variant drops emitter-only fields',
    );
    const target = new Target();
    const object = Object.freeze({
      id: 'art',
      target,
      spec: Object.freeze({ breakable: true }),
      revision: 1,
    });
    objects.push(object);
    const igniteGoal = scene.objective('ignite-art', {
      type: 'ignite',
      count: 1,
      targets: ['art'],
    });
    let hits = 0;
    target.addEventListener('joyride:object:ignite', (event) => {
      hits++;
      assert.equal(event.detail.object, object);
      assert(Object.isFrozen(event.detail.point));
    });
    world.events.emit({
      kind: 'object',
      type: 'ignite',
      element: target,
      vehicleId: car.id,
      point: { x: 20, y: 30 },
    });
    world.events.drain(() => {});
    assert.equal(hits, 0, 'core events do not dispatch inside contact draining');
    assert.equal(
      igniteGoal.state[0].current,
      0,
      'objectives wait for committed gameplay event delivery',
    );
    const zoneStep = vi.spyOn(scene.zones, 'step');
    const previousSpin = entity.sim.body.spin;
    entity.sim.body.spin = 1.75;
    scene.step(1 / 120, true);
    const zoneVehicle = zoneStep.mock.calls[0][0].find((vehicle) => vehicle.id === car.id);
    assert.equal(zoneVehicle.angularVelocity, -1.75, 'pickup contact receives viewport-axis spin');
    assert.equal(zoneVehicle.pixelsPerMeter, 28, 'pickup contact receives the document scale');
    assert.equal(
      zoneVehicle.mask,
      pickupMask,
      'pickup contact receives the actual collision silhouette',
    );
    assert.ok(
      maskRequests.some(
        ({ preset, damage }) => preset === entity.sim.car.preset && damage === entity.damage,
      ),
      'the silhouette query includes the current vehicle damage',
    );
    entity.sim.body.spin = previousSpin;
    zoneStep.mockRestore();
    assert.equal(hits, 1);
    assert.equal(
      igniteGoal.state[0].complete,
      true,
      'real game ignition events advance objectives',
    );
    const neighbor = {
      id: 'neighbor',
      target: new Target(),
      spec: { breakable: true },
      revision: 1,
    };
    objects.push(neighbor);
    assert.equal(scene.resetObject('art'), true);
    assert.deepEqual(objectResets, ['art']);
    assert.equal(resets, 0, 'resetting one object never resets the world');
    assert.equal(scene.removeObject('art'), true);
    assert.equal(registry.get(target).spec.enabled, false);
    assert.equal(
      registry.get(neighbor.target).spec.enabled,
      undefined,
      'removing one object preserves its neighbor',
    );
    assert.equal(target.isConnected, true, 'remove does not delete HTML');
    assert.equal(scene.resetObject('missing'), false);
    let resetEvents = 0;
    const onReset = () => {
      resetEvents++;
      assert.equal(resets, resetEvents, 'host reset runs after engine-owned objects restore');
    };
    root.addEventListener('joyride:reset', onReset);
    scene.reset();
    assert.equal(resets, 1);
    assert.equal(resetEvents, 1, 'one root notification resets application-owned readouts');
    assert.equal(
      registry.get(target).spec.enabled,
      true,
      'scene reset restores objects removed through the inspector',
    );
    scene.dispose();
    scene.reset();
    assert.equal(resetEvents, 1, 'disposed scenes cannot dispatch reset events');
    root.removeEventListener('joyride:reset', onReset);
    assert.equal(
      entities.size,
      1,
      'runtime disposal removes owned cars and retains host-owned player',
    );
    assert.equal(participants.size, 0);
    assert.throws(() => car.useSlot(1), /unavailable/);
    assert.throws(
      () => car.pickupEffect({ color: '#349dff', angle: 0, velocity: 0 }),
      /unavailable/,
    );
    assert.equal(diagnostics.length, 0);
    const { PlaygroundRegistry } =
      await import('../packages/engine/src/authoring/bindings/registry.ts');
    const authored = new PlaygroundRegistry(root, {
      liquids: { ink: { base: 'paint', color: '#5271ff' } },
      vehicles: {
        artist: { base: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject', liquid: 'ink' } } },
      },
    });
    const secondScene = new PagePlayground(authored, world);
    const player = secondScene.player;
    player.update({ vehicle: 'artist', appearance: 'light' });
    const ink = authored.resolveLiquid('ink');
    assert.equal(
      player.state.slots[1].liquid,
      'ink',
      'public recipe snapshots preserve authored material names',
    );
    assert.equal(
      entities.get('player').slots[1].liquid,
      ink,
      'physics resolves private material identity',
    );
    assert(Object.isFrozen(player.state.slots[1]), 'public nested slot snapshots are immutable');
    assert.equal(controls.get('player').kind, 'player', 'recipe changes retain control ownership');
    player.update({ appearance: 'dark' });
    assert.equal(
      player.state.slots[1].liquid,
      'ink',
      'appearance-only patches retain the current resolved emitter',
    );
    const savedPlayer = entities.get('player').captureState();
    const savedParticipants = new Map(
      [...participants].map(([name, participant]) => [name, participant.captureState()]),
    );
    player.update({ vehicle: 'mazda-mx5-nd-2019' });
    entities.get('player').restoreState(savedPlayer);
    for (const [name, state] of savedParticipants) participants.get(name).restoreState(state);
    assert.equal(player.state.vehicle, 'artist', 'checkpoints restore authored vehicle identity');
    assert.equal(
      player.state.slots[1].liquid,
      'ink',
      'checkpoints retain authored emitter identity',
    );
    world.configureVehicle('player', { preset: vehiclePresets.porsche911997 });
    assert.equal(
      player.state.vehicle,
      vehiclePresets.porsche911997.id,
      'host preset changes invalidate the cached recipe identity',
    );
    player.update({ appearance: 'light' });
    assert.equal(
      entities.get('player').sim.car.preset,
      vehiclePresets.porsche911997,
      'a later appearance patch cannot resurrect a stale recipe',
    );
    player.update({
      vehicle: 'mazda-mx5-nd-2019',
      slots: { 1: { action: 'eject', liquid: 'mud' } },
    });
    player.update({ vehicle: 'mazda-mx5-nd-2019' });
    assert.equal(
      player.state.slots[1].liquid,
      'oil',
      'explicitly selecting the same preset rebases inherited defaults',
    );
    secondScene.dispose();
    for (const id of entities.keys()) world.removeVehicle(id);
    authored.dispose();
    for (const id of entities.keys()) world.removeVehicle(id);
    console.log(
      'Page playground passed: atomic vehicle configuration, controls, document positions, checkpoint-aware handles, slot variants, safe object events and ownership cleanup.',
    );
  }
});
