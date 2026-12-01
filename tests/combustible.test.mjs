import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('combustible regressions', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'HTMLElement',
    class {
      constructor() {
        this.style = { opacity: '' };
        this.dataset = {};
      }
    },
  );
  vi.stubGlobal('Node', globalThis.HTMLElement);
  vi.stubGlobal('window', { scrollX: 0, scrollY: 0 });
  {
    const [
      { DomCollisions, CombustibleObject },
      {
        Burnable,
        combustibleBurnDownDamage,
        combustibleDamage,
        combustibleEmission,
        combustibleStage,
        objectNumber,
        objectPoints,
      },
      { vehiclePresets, machineGunProfile, rocketProfile },
      { Car, Simulation },
      { VehicleEntity },
      { Renderer },
      { CombustionEffects },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/combustion/combustible.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/rendering/renderer.ts'),
      import('../packages/engine/src/rendering/fire/combustion-effects.ts'),
    ]);
    const preset = vehiclePresets.porsche911997;
    assert.equal(combustibleStage(100, 100), 'intact');
    assert.equal(combustibleStage(50, 100), 'smoking');
    assert.equal(combustibleStage(35, 100), 'smouldering');
    assert.equal(combustibleStage(25, 100), 'burning');
    assert.equal(combustibleStage(0, 100), 'exploded');
    assert.equal(
      combustibleBurnDownDamage(200, 5, 5),
      50,
      'a full burn interval consumes the configured ignition fraction of health',
    );
    const damaged = new Burnable(100);
    assert.equal(damaged.healthBarAlpha(1000), 0, 'untouched health stays hidden');
    damaged.damage(10, 1000);
    assert.equal(damaged.healthBarAlpha(1000), 0, 'health reveals without popping in');
    assert.equal(damaged.healthBarAlpha(1200), 1);
    assert.ok(damaged.healthBarAlpha(3500) < 1, 'health fades after the hold');
    assert.equal(damaged.healthBarAlpha(3900), 0);
    damaged.health = 25;
    assert.equal(damaged.healthBarAlpha(5000), 1, 'a burning object keeps its health visible');
    damaged.resetBurnable();
    assert.equal(damaged.health, damaged.maxHealth, 'reset restores full health');
    assert.ok(
      damaged.healthBarAlpha(performance.now() + 150) > 0,
      'restoring health reveals the bar',
    );
    const defaultPoints = { hasAttribute: () => false, getAttribute: () => null };
    assert.equal(objectPoints(defaultPoints, 20, 20), 10, 'small objects still award points');
    assert.equal(objectPoints(defaultPoints, 100, 100), 40, 'default points follow object area');
    assert.equal(
      objectPoints({ hasAttribute: () => true, getAttribute: () => '125' }, 100, 100),
      125,
      'authors can override the default',
    );
    const textAwards = [];
    const textScene = new DomCollisions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (_point, points) => textAwards.push(points),
    );
    const title = new HTMLElement();
    title.hasAttribute = () => false;
    title.getAttribute = () => null;
    title.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 100 });
    textScene.runs = [
      { kind: 'destructible', root: title, glyphs: [{ burnFinished: true }] },
      { kind: 'destructible', root: title, glyphs: [{ burnFinished: true }] },
    ];
    textScene.endStep(1 / 120);
    textScene.endStep(1 / 120);
    assert.deepEqual(textAwards, [40], 'all runs of one destroyed title award points once');
    assert.equal(textScene.totalPoints, 40, 'the total includes the title value');
    assert.equal(
      objectNumber({ hasAttribute: () => false, getAttribute: () => null }, 'data-jr-points', 0),
      0,
    );
    const bulletDps =
      combustibleDamage('bullet', preset) * 2 * machineGunProfile(preset).roundsPerSecond;
    const rocketDps = combustibleDamage('rocket', preset) * rocketProfile(preset).roundsPerSecond;
    const flameDps = combustibleDamage('flame', preset, 1);
    assert.ok(Math.abs(bulletDps - rocketDps) < 0.001);
    assert.ok(Math.abs(rocketDps - flameDps) < 0.001);
    const explosions = [];
    const pointAwards = [];
    const scene = new DomCollisions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (point, points) => pointAwards.push({ point, points }),
    );
    scene.dirty = false;
    scene.preset = preset;
    const element = new HTMLElement();
    element.isConnected = true;
    const object = new CombustibleObject(
      element,
      { x: 40, y: -10, width: 30, height: 20 },
      100,
      12,
      { x: 52, y: 0 },
      { alpha: new Uint8Array(64 * 64).fill(255), pixelWidth: 64, pixelHeight: 64 },
      '',
    );
    assert.ok(object instanceof Burnable);
    scene.combustibles.set(element, object);
    const levels = [100, 50, 35, 25, 10, 1].map((health) => {
      object.health = health;
      return scene.burningProximity({ x: 55, y: 0 });
    });
    assert.equal(levels[0], 0, 'healthy objects are silent');
    assert.ok(levels[1] > 0, 'the 50% smoke stage starts the quiet fire loop');
    assert.ok(levels.slice(2).every((level, index) => level > levels[index + 1]));
    object.health = 42;
    element.style.opacity = '0.6';
    const sceneCheckpoint = scene.captureState();
    object.health = 8;
    element.style.opacity = '0.1';
    scene.restoreState(sceneCheckpoint);
    assert.equal(
      scene.combustibles.get(element).health,
      42,
      'checkpoint restores combustible health and object identity',
    );
    assert.equal(element.style.opacity, '0.6', 'checkpoint restores the visible object');
    scene.combustibles.get(element).health = 8;
    element.style.opacity = '0.1';
    const clearArtwork = scene.artwork.clear.bind(scene.artwork);
    let failOnce = true;
    scene.artwork.clear = () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('injected artwork restore failure');
      }
      clearArtwork();
    };
    assert.throws(() => scene.restoreState(sceneCheckpoint), /injected artwork restore failure/);
    assert.equal(scene.combustibles.get(element).health, 8);
    assert.equal(element.style.opacity, '0.1', 'failed restore recovers visible object style');
    scene.artwork.clear = clearArtwork;
    scene.restoreState(sceneCheckpoint);
    scene.combustibles.set(element, object);
    const bars = [];
    const healthLabels = [];
    const context = {
      save() {},
      restore() {},
      beginPath() {},
      fill() {},
      roundRect: (...args) => bars.push(args),
      measureText: (value) => ({ width: value.length * 6 }),
      fillText: (value) => healthLabels.push(value),
    };
    object.health = 50;
    scene.drawHealthBars(context, { x: 10, y: 5 }, { width: 100, height: 100 });
    assert.equal(bars.length, 0, 'health stays hidden until the object takes damage');
    object.damage(1, performance.now() - 200);
    object.health = 50;
    scene.drawHealthBars(context, { x: 10, y: 5 }, { width: 100, height: 100 });
    assert.equal(bars.length, 3, 'recently damaged objects draw a track, fill and value plate');
    assert.equal(bars[0][1], 20, 'health bars sit 15px below the object after scrolling');
    assert.equal(bars[1][2], 17, 'health fill follows the remaining health ratio');
    scene.setShowHealthBars(false);
    scene.drawHealthBars(context, { x: 10, y: 5 }, { width: 100, height: 100 });
    assert.equal(
      bars.length,
      6,
      'damaged objects remain visible when player mini bars are disabled',
    );
    scene.setShowHealthBars(true);
    scene.drawHealthBars(context, { x: 10, y: 5 }, { width: 100, height: 100 });
    assert.deepEqual(
      healthLabels,
      ['50 HP', '50 HP', '50 HP'],
      'numeric health is always present independently of player mini-bar visibility',
    );
    const hoverScene = new DomCollisions();
    const hoverVehicle = new VehicleEntity('hover', new Simulation());
    const hoverRenderer = {
      documentPoint: () => ({ x: 80, y: 60 }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
      documentScale: () => 20,
    };
    hoverScene.setShowHealthBars(false);
    hoverScene.setHoveredVehicle(hoverVehicle.id);
    hoverVehicle.sim.car.coatWithOil(0);
    const beforeHover = bars.length;
    hoverScene.drawHealthBars(
      context,
      { x: 0, y: 0 },
      { width: 200, height: 200 },
      hoverVehicle,
      hoverRenderer,
    );
    assert.equal(bars.length, beforeHover, 'hover cannot reveal bars disabled by the HUD');
    const enemy = new VehicleEntity('enemy', new Simulation());
    enemy.controlSource = 'scripted';
    enemy.sim.car.damage(20, performance.now() - 200);
    const beforeEnemy = bars.length;
    hoverScene.drawHealthBars(
      context,
      { x: 0, y: 0 },
      { width: 200, height: 200 },
      hoverVehicle,
      hoverRenderer,
      [enemy],
    );
    assert.equal(
      bars.length,
      beforeEnemy + 3,
      'enemy damage reveals its mini health bar with player HUD on',
    );
    assert.ok(healthLabels.includes('580 HP'));
    const beforeAiFocus = bars.length;
    hoverScene.drawHealthBars(
      context,
      { x: 0, y: 0 },
      { width: 200, height: 200 },
      enemy,
      hoverRenderer,
    );
    assert.equal(
      bars.length,
      beforeAiFocus + 3,
      'non-player focus is still an enemy, not a player bar',
    );
    hoverScene.setShowHealthBars(true);
    hoverScene.drawHealthBars(
      context,
      { x: 0, y: 0 },
      { width: 200, height: 200 },
      hoverVehicle,
      hoverRenderer,
    );
    assert.ok(healthLabels.includes('600 HP'), 'mini health always includes the value');
    assert.equal(
      healthLabels.filter((label) => label === 'Oil').length,
      0,
      'no status effect label/bar is drawn',
    );
    hoverScene.setHoveredVehicle(null);
    const afterHover = bars.length;
    hoverScene.drawHealthBars(
      context,
      { x: 0, y: 0 },
      { width: 200, height: 200 },
      hoverVehicle,
      hoverRenderer,
    );
    assert.equal(bars.length, afterHover, 'untouched health hides again after hover');
    hoverVehicle.sim.body.position = { x: 4, y: 2 };
    hoverVehicle.sim.car.health = 20;
    hoverVehicle.sim.car.damage(20);
    hoverVehicle.synchronizeLifecycle();
    hoverVehicle.restoreHealth();
    assert.equal(hoverVehicle.sim.car.health, hoverVehicle.sim.car.maxHealth);
    assert.equal(hoverVehicle.sim.car.stage, 'intact', 'restoring health stops vehicle burning');
    assert.equal(hoverVehicle.lifecycleState, 'drivable');
    assert.deepEqual(hoverVehicle.sim.body.position, { x: 4, y: 2 });
    const car = new Car();
    assert.ok(car instanceof Burnable, 'vehicles share the object burn lifecycle');
    assert.equal(car.maxHealth, 600);
    assert.equal(car.takeImpact(2.9), false, 'low speed contact is harmless');
    assert.equal(car.health, 600);
    assert.equal(
      car.takeImpact(100, { x: 1, y: 0.4 }),
      false,
      'one crash cannot destroy a fresh car',
    );
    assert.ok(car.health >= 420, 'damage from one impact is capped');
    assert.equal(car.stage, 'intact');
    car.takeImpact(100);
    assert.equal(car.stage, 'smoking');
    car.takeImpact(100);
    assert.equal(car.stage, 'burning');
    assert.deepEqual(
      car.burnOriginLocal,
      { x: 0.7, y: 0 },
      'fire starts at the collision that crosses the ignition threshold',
    );
    assert.equal(car.takeImpact(100), true, 'a fatal impact explodes once');
    assert.equal(car.takeImpact(100), false, 'an exploded car cannot explode twice');
    car.reset();
    assert.equal(car.stage, 'intact');
    assert.equal(car.health, car.maxHealth);
    object.health = 100;
    const from = { x: 0, y: 0 },
      to = { x: 100, y: 0 };
    assert.ok(scene.bulletImpact(from, to, 2));
    assert.ok(object.health < 100);
    object.health = 50;
    const masks = [];
    const blasts = [];
    const renderer = {
      emitSceneFire: (mask) => masks.push(mask),
      emitSmoulder: () => {},
      emitCombustibleExplosion: (point, radius) => explosions.push({ point, radius }),
      emitCombustibleBlast: (point, radius, age) => blasts.push({ point, radius, age }),
    };
    scene.advanceBurn(1 / 60, renderer);
    assert.equal(masks.at(-1).smokeOnly, true);
    const firstSmoke = masks.at(-1);
    object.health = 35;
    scene.advanceBurn(1 / 60, renderer);
    assert.equal(masks.at(-1).smokeOnly, true);
    assert.ok(masks.at(-1).smokeRate > masks.at(-2).smokeRate);
    assert.ok(masks.at(-1).fixedRadius > firstSmoke.fixedRadius);
    object.health = 25;
    scene.advanceBurn(1 / 60, renderer);
    const weakFire = masks.at(-1);
    assert.equal(weakFire.smokeOnly, false);
    assert.ok(weakFire.fixedRadius > 0);
    object.health = 10;
    scene.advanceBurn(1 / 60, renderer);
    assert.ok(masks.at(-1).intensity > weakFire.intensity);
    assert.ok(masks.at(-1).fixedRadius > weakFire.fixedRadius);
    object.health = 1;
    scene.rocketImpact(from, to, 2);
    assert.equal(object.health, 0);
    assert.equal(element.style.opacity, '0');
    const maskCountAfterExplosion = masks.length;
    scene.advanceBurn(1 / 60, renderer);
    scene.advanceBurn(1 / 60, renderer);
    assert.equal(explosions.length, 1, 'The object emits one visual burst');
    assert.deepEqual(
      pointAwards.map((award) => award.points),
      [12],
      'Destruction points award once',
    );
    assert.ok(blasts.length > 0, 'Explosion feeds the radial fire burst');
    const fireballMasks = masks.slice(maskCountAfterExplosion);
    assert.equal(
      fireballMasks.length,
      2,
      'The fireball receives the complete object mask throughout its burst',
    );
    assert.equal(fireballMasks[0].alpha, object.alpha);
    assert.deepEqual(
      [fireballMasks[0].x, fireballMasks[0].y, fireballMasks[0].width, fireballMasks[0].height],
      [40, -10, 30, 20],
    );
    assert.ok(fireballMasks[1].blastAge > fireballMasks[0].blastAge);
    scene.advanceBurn(0.5, renderer);
    assert.equal(
      masks.length,
      maskCountAfterExplosion + 2,
      'The full-footprint burst ends while its GPU smoke can continue fading',
    );
    scene.restoreCombustibles();
    assert.equal(
      element.style.opacity,
      '0.6',
      'restoration preserves the most recent authored opacity before the explosion',
    );
    object.resetBurnable();
    scene.combustibles.set(element, object);
    scene.applyCombustibleDamage(object, object.maxHealth);
    assert.equal(element.style.opacity, '0');
    element.style.opacity = '0.8';
    scene.restoreCombustibles();
    assert.equal(
      element.style.opacity,
      '0.8',
      'cleanup does not overwrite application styling changed after the explosion',
    );
    const vehicleFire = [],
      vehicleExplosions = [],
      vehicleBlasts = [];
    let repairs = 0,
      respawns = 0;
    const vehicleRenderer = {
      combustion: Object.assign(Object.create(CombustionEffects.prototype), {
        vehicleAlpha: new WeakMap(),
      }),
      emitVehicleBurn: Renderer.prototype.emitVehicleBurn,
      documentScale: () => 30,
      documentPoint: (point) => point,
      carVisualOffset: () => ({ x: 0, y: 0 }),
      emitSceneFire: (mask) => vehicleFire.push(mask),
      emitCombustibleExplosion: (point) => vehicleExplosions.push(point),
      emitCombustibleBlast: (point) => vehicleBlasts.push(point),
    };
    const mask = {
      lengthM: 4,
      widthM: 2,
      alpha: { columns: 2, rows: 2, solid: new Uint8Array([1, 1, 1, 1]) },
    };
    const vehicleSim = {
      mode: 'car',
      car,
      body: { position: { x: 10, y: 20 }, angle: Math.PI / 4 },
      resetAtCurrentPose() {
        respawns++;
        car.reset();
      },
    };
    const vehicle = new VehicleEntity('player', vehicleSim);
    vehicle.damage.reset = () => repairs++;
    const burnStep = (seconds) => {
      const frame = vehicle.advanceBurn(seconds);
      if (frame) vehicleRenderer.emitVehicleBurn(vehicle, frame, mask, seconds);
    };
    for (const health of [300, 210, 150, 60]) {
      car.health = health;
      burnStep(0);
      const emission = combustibleEmission(health, car.maxHealth, 120, 60);
      const actual = vehicleFire.at(-1);
      for (const property of [
        'age',
        'spreadSeconds',
        'burnSeconds',
        'fixedRadius',
        'intensity',
        'smokeOnly',
        'smokeRate',
      ])
        assert.equal(
          actual[property],
          emission[property],
          `${property} matches the shared combustible profile at ${health} health`,
        );
    }
    assert.equal(vehicleFire[0].smokeOnly, true, 'the vehicle first smokes at 50% health');
    assert.equal(vehicleFire[1].smokeOnly, true, 'the vehicle smoulders at 35% health');
    assert.equal(vehicleFire[2].smokeOnly, false, 'the vehicle first catches fire at 25% health');
    assert.ok(vehicleFire[3].intensity > vehicleFire[2].intensity, 'fire grows toward zero health');
    assert.equal(
      vehicleFire.at(-1).angle,
      -Math.PI / 4,
      'the burning mask rotates with the vehicle',
    );
    car.health = 1;
    car.takeImpact(4);
    burnStep(1 / 60);
    assert.equal(vehicleExplosions.length, 1);
    assert.ok(vehicleBlasts.length > 0);
    assert.equal(
      vehicleFire.at(-1).blastAge,
      1 / 60,
      'The exploded vehicle emits fuel across its rotated body mask',
    );
    assert.equal(vehicleFire.at(-1).alpha.length, 4);
    burnStep(3);
    assert.equal(respawns, 1);
    assert.equal(repairs, 1);
    assert.equal(car.health, car.maxHealth);
    assert.equal(vehicle.lifecycleState, 'drivable');
    vehicle.dispose();
    console.log(
      'Combustible stages, vehicle inheritance, GPU burn masks, and one-shot blasts passed.',
    );
  }
});
