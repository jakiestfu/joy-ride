import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('flamethrower regressions', async () => {
  vi.stubGlobal('document', {
    createElement: () => {
      const context = {
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData() {},
      };
      return { width: 0, height: 0, getContext: () => context };
    },
  });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  {
    const [
      { SideFlamethrower },
      { Simulation },
      { vehiclePresets, flamethrowerProfile },
      { DomCollisions },
      { sideWeaponMuzzle },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/weapons/side-flamethrower.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/rendering/weapons/side-weapon-mount.ts'),
    ]);
    const sim = new Simulation();
    sim.setPreset(vehiclePresets.porsche911997);
    const flame = new SideFlamethrower();
    const dt = 1 / 60;
    let contactSeconds = 0;
    let smoke = 0;
    let muzzleSmoke = 0;
    let visibleFire = 0;
    let firstSegment = Infinity;
    let farthestReach = 0;
    let turned = false;
    let oldDirectionAfterTurn = false;
    let newDirectionAfterTurn = false;
    const step = (pressed) => {
      sim.lastInput = { throttle: 0, steer: 0, action: false, flamethrower: pressed };
      flame.step(
        dt,
        sim,
        (event) => {
          smoke += event.amount;
          if (
            Math.hypot(event.point.x - sim.body.position.x, event.point.y - sim.body.position.y) < 3
          )
            muzzleSmoke++;
        },
        (from, to, _radius, seconds) => {
          contactSeconds += seconds;
          firstSegment = Math.min(firstSegment, Math.hypot(to.x - from.x, to.y - from.y));
          farthestReach = Math.max(
            farthestReach,
            Math.hypot(to.x - sim.body.position.x, to.y - sim.body.position.y),
          );
        },
        (from, to) => {
          visibleFire++;
          if (turned) {
            const dx = Math.abs(to.x - from.x),
              dy = Math.abs(to.y - from.y);
            if (dx > dy * 2) oldDirectionAfterTurn = true;
            if (dy > dx * 2) newDirectionAfterTurn = true;
          }
        },
      );
    };
    step(true);
    for (let i = 0; i < 25; i++) step(false);
    if (flame.state !== 'closed' || contactSeconds || smoke || visibleFire)
      throw Error('A tap fired when the flamethrower must be held through opening');
    for (let i = 0; i < 25; i++) step(true);
    if (
      flame.state !== 'active' ||
      !flame.firing ||
      contactSeconds <= 0 ||
      smoke <= 0 ||
      muzzleSmoke <= 0 ||
      visibleFire <= 0
    )
      throw Error('Holding 3 did not emit fire with muzzle smoke');
    if (firstSegment > 1 || farthestReach > 5.8)
      throw Error('Flamethrower drew its full range instead of emitting from the muzzle');
    for (let i = 0; i < 20; i++) step(true);
    if (farthestReach < flamethrowerProfile(sim.car.preset).rangeM * 0.85)
      throw Error('Emitted fire never traveled to its configured range');
    for (let i = 0; i < 75; i++) step(false);
    if (flame.state !== 'closed' || flame.firing)
      throw Error('Flamethrower did not stop and retract on release');
    for (let i = 0; i < 110; i++) {
      if (i === 50) {
        sim.body.angle = Math.PI / 2;
        turned = true;
      }
      step(true);
    }
    if (flame.state !== 'active') throw Error('Holding 3 did not keep the flame firing');
    if (!oldDirectionAfterTurn || !newDirectionAfterTurn)
      throw Error('Turning the car redirected flame already emitted into the world');
    for (let i = 0; i < 30; i++) step(false);
    if (flame.state !== 'closed') throw Error('Flamethrowers did not retract after release');
    sim.body.angle = 0;
    const wallX = sim.body.world(sideWeaponMuzzle(sim.car.preset, 1)).x + 1.2;
    const blockedFlame = new SideFlamethrower();
    let impacts = 0,
      impactFlares = 0,
      farthestFireX = -Infinity;
    sim.lastInput = { throttle: 0, steer: 0, action: false, flamethrower: true };
    for (let i = 0; i < 80; i++)
      blockedFlame.step(
        dt,
        sim,
        () => {},
        (from, to) => {
          if (from.x > wallX || to.x < wallX) return null;
          impacts++;
          const t = (wallX - from.x) / (to.x - from.x);
          return { x: wallX, y: from.y + (to.y - from.y) * t };
        },
        (from, to) => {
          farthestFireX = Math.max(farthestFireX, to.x);
          if (from.x === wallX && to.x === wallX) impactFlares++;
        },
      );
    if (!impacts || !impactFlares || farthestFireX > wallX + 1e-6)
      throw Error('Flame jets did not stop and flare at their first obstacle');
    const scene = new DomCollisions();
    scene.dirty = false;
    const root = {};
    const part = (x) => ({
      base: { x, y: 0, width: 18, height: 20 },
      ink: { x, y: 0, width: 18, height: 20 },
      source: { x: 0, y: 0, width: 18, height: 20 },
      offset: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      spin: 0,
      detached: false,
      impactCooldown: 0,
    });
    const near = part(20),
      close = part(42),
      far = part(120);
    scene.runs = [
      {
        kind: 'destructible',
        root,
        glyphs: [
          { ink: near.ink, fragments: [near] },
          { ink: close.ink, fragments: [close] },
          { ink: far.ink, fragments: [far] },
        ],
      },
    ];
    if (scene.managedBytes <= 0) throw Error('Destructible text had no managed-memory footprint');
    const profile = {
      ...flamethrowerProfile(sim.car.preset),
      ignitionSeconds: 0.5,
      spreadSeconds: 0.4,
      burnSeconds: 1,
    };
    const firstHit = scene.flameContact({ x: 0, y: 10 }, { x: 145, y: 10 }, 4, dt, profile);
    if (
      !firstHit ||
      firstHit.x <= near.base.x ||
      firstHit.x >= near.base.x + near.base.width ||
      !scene.artworkFire.flameExposure.has(near) ||
      scene.artworkFire.flameExposure.has(close) ||
      scene.artworkFire.flameExposure.has(far)
    )
      throw Error('Flame did not overlap the first piece or heated pieces behind it');
    scene.artworkFire.flameExposure.clear();
    scene.artworkFire.flameTouched.clear();
    scene.artworkFire.flameGlyphHeat.clear();
    scene.artworkFire.flameGlyphTouched.clear();
    const tiny = part(70);
    tiny.base.width = tiny.ink.width = tiny.source.width = 4;
    tiny.detached = true;
    scene.runs[0].glyphs.push({ ink: tiny.ink, fragments: [tiny] });
    const passThrough = scene.flameContact({ x: 65, y: 10 }, { x: 86, y: 10 }, 4, dt, profile);
    if (passThrough || !scene.artworkFire.flameExposure.has(tiny))
      throw Error('A narrow loose fragment blocked the full flame jet');
    scene.walls = [{ rect: { x: 80, y: 0, width: 10, height: 20 } }];
    const behindTiny = scene.flameContact({ x: 65, y: 10 }, { x: 86, y: 10 }, 4, dt, profile);
    if (!behindTiny || behindTiny.x >= 80)
      throw Error('Flame passed through a wall behind a narrow fragment');
    scene.walls = [];
    scene.runs[0].glyphs.pop();
    scene.artworkFire.flameExposure.clear();
    scene.artworkFire.flameTouched.clear();
    scene.artworkFire.flameGlyphHeat.clear();
    scene.artworkFire.flameGlyphTouched.clear();
    let burningSmokeRate = 0;
    const renderer = {
      emitSceneFire: (mask) => {
        visibleFire++;
        burningSmokeRate = Math.max(burningSmokeRate, mask.smokeRate ?? 0);
      },
    };
    for (let i = 0; i < 29; i++) {
      scene.flameContact({ x: 0, y: 10 }, { x: 25, y: 10 }, 4, dt, profile);
      scene.advanceBurn(dt, renderer);
    }
    if (scene.artworkFire.burning.size) throw Error('Text ignited before configured exposure');
    scene.flameContact({ x: 0, y: 10 }, { x: 25, y: 10 }, 4, dt, profile);
    for (let i = 0; i < 30; i++) {
      scene.advanceBurn(dt, renderer);
      scene.exposeToFire(scene.burningFireSources(), dt);
    }
    if (!scene.artworkFire.burning.has(close) || scene.artworkFire.burning.has(far))
      throw Error('Fire did not spread only to nearby pieces');
    scene.advanceBurn(1.1, renderer);
    if (!near.burnFinished || !close.burnFinished || far.burnAmount)
      throw Error('Burning nearby pieces affected remote debris');
    far.detached = true;
    far.offset.x = 110;
    for (let i = 0; i < 30; i++) {
      scene.flameContact({ x: 200, y: 10 }, { x: 235, y: 10 }, 4, dt, profile);
      scene.advanceBurn(dt, renderer);
    }
    scene.advanceBurn(1.1, renderer);
    if (
      !far.burnFinished ||
      !scene.artworkFire.burned.has(root) ||
      burningSmokeRate <= 0 ||
      visibleFire <= 1
    )
      throw Error('Detached debris did not burn and clear its collision state');
    if (scene.firstProjectileHit({ x: 0, y: 10 }, { x: 155, y: 10 }, 2))
      throw Error('Fully burned glyphs still have projectile collision boxes');
    if (scene.managedBytes !== 0) throw Error('Fully burned text retained measured effect state');
    // Fire must jump between distinct destructible objects, within the profile's
    // configurable edge gap, without igniting an unrelated distant object.
    const spreading = new DomCollisions();
    spreading.dirty = false;
    const source = part(20),
      adjacent = part(56),
      distant = part(130);
    spreading.runs = [source, adjacent, distant].map((piece) => ({
      kind: 'destructible',
      glyphs: [{ ink: piece.ink, fragments: [piece] }],
    }));
    const spreadProfile = flamethrowerProfile(sim.car.preset);
    for (let i = 0; i < 35; i++) {
      spreading.flameContact({ x: 0, y: 10 }, { x: 25, y: 10 }, 4, dt, spreadProfile);
      spreading.advanceBurn(dt, renderer);
    }
    if (!spreading.artworkFire.burning.has(source))
      throw Error('The source object did not catch fire');
    for (let i = 0; i < 170; i++) {
      spreading.advanceBurn(dt, renderer);
      spreading.exposeToFire(spreading.burningFireSources(), dt);
    }
    if (!spreading.artworkFire.burning.has(adjacent) || spreading.artworkFire.burning.has(distant))
      throw Error('Fire did not spread between nearby destructible objects');
    // A sustained press must ignite a nearby painted letter after the
    // emitted jet has actually traveled from the muzzle to its ink.
    const tapScene = new DomCollisions();
    tapScene.dirty = false;
    const muzzle = sim.body.world(sideWeaponMuzzle(sim.car.preset, 1));
    const target = part((muzzle.x + 2.5) * 28);
    target.base.y = target.ink.y = muzzle.y * 28 - 10;
    target.fireAlpha = new Uint8Array(target.source.width * target.source.height * 4).fill(255);
    tapScene.runs = [{ kind: 'destructible', glyphs: [{ ink: target.ink, fragments: [target] }] }];
    const tapFlame = new SideFlamethrower();
    let tapContacts = 0;
    let maxTapExposure = 0;
    for (let i = 0; i < 110; i++) {
      tapScene.advanceBurn(dt, renderer);
      sim.lastInput = { throttle: 0, steer: 0, action: false, flamethrower: i < 85 };
      tapFlame.step(
        dt,
        sim,
        () => {},
        (from, to, radius, seconds) => {
          const hit = tapScene.flameContact(
            { x: from.x * 28, y: from.y * 28 },
            { x: to.x * 28, y: to.y * 28 },
            radius * 28,
            seconds,
            flamethrowerProfile(sim.car.preset),
          );
          if (hit) tapContacts++;
          maxTapExposure = Math.max(
            maxTapExposure,
            tapScene.artworkFire.flameExposure.get(target) ?? 0,
          );
          return hit ? { x: hit.x / 28, y: hit.y / 28 } : null;
        },
      );
    }
    if (!target.burnAmount || target.burnAmount <= 0)
      throw Error(
        `Holding the flamethrower did not ignite a nearby ink-masked letter ` +
          `(contacts ${tapContacts}, max exposure ${maxTapExposure.toFixed(2)})`,
      );
    // Real destructible text is split into small ink tiles. Holding fire must
    // ignite at least one tile near the far end of the flame's reach.
    const tiledScene = new DomCollisions();
    tiledScene.dirty = false;
    const tileX = (muzzle.x + 4.5) * 28;
    const tileY = muzzle.y * 28 - 90;
    const tiles = [];
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 9; x++) {
        const tile = part(tileX + x * 10);
        tile.base.y = tile.ink.y = tileY + y * 10;
        tile.base.width = tile.ink.width = tile.source.width = 10;
        tile.base.height = tile.ink.height = tile.source.height = 10;
        tile.source.x = x * 10;
        tile.source.y = y * 10;
        tile.fireAlpha = new Uint8Array(400).fill(255);
        tiles.push(tile);
      }
    tiledScene.runs = [
      {
        kind: 'destructible',
        glyphs: [
          {
            ink: { x: tileX, y: tileY, width: 90, height: 120 },
            fragments: tiles,
          },
        ],
      },
    ];
    const tiledFlame = new SideFlamethrower();
    let tiledPeakExposure = 0;
    const initialY = sim.body.position.y;
    for (let i = 0; i < 130; i++) {
      sim.body.position.y += 0.015;
      tiledScene.advanceBurn(dt, renderer);
      sim.lastInput = { throttle: 0, steer: 0, action: false, flamethrower: i < 100 };
      tiledFlame.step(
        dt,
        sim,
        () => {},
        (from, to, radius, seconds) => {
          const hit = tiledScene.flameContact(
            { x: from.x * 28, y: from.y * 28 },
            { x: to.x * 28, y: to.y * 28 },
            radius * 28,
            seconds,
            flamethrowerProfile(sim.car.preset),
          );
          return hit ? { x: hit.x / 28, y: hit.y / 28 } : null;
        },
      );
      tiledPeakExposure = Math.max(
        tiledPeakExposure,
        ...tiles.map((tile) => tiledScene.artworkFire.flameExposure.get(tile) ?? 0),
      );
    }
    sim.body.position.y = initialY;
    if (!tiles.some((tile) => (tile.burnAmount ?? 0) > 0))
      throw Error(
        `Holding the flamethrower did not ignite tiled text at 4.5 m; ` +
          `peak exposure ${tiledPeakExposure.toFixed(2)}`,
      );
    // Attached tiles must feed one connected object mask, rather than leave
    // a visible grid of independently animated fire sources.
    const joinedScene = new DomCollisions();
    joinedScene.dirty = false;
    const left = part(20),
      right = part(38);
    right.source.x = 18;
    let maskReads = 0;
    const pixels = new Uint8ClampedArray(72 * 40 * 4);
    for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
    const bitmap = {
      width: 72,
      height: 40,
      getContext: () => ({
        getImageData: () => {
          maskReads++;
          return { data: pixels };
        },
        save() {},
        setTransform() {},
        beginPath() {},
        arc() {},
        fill() {},
        restore() {},
      }),
    };
    const joinedGlyph = {
      ink: { x: 20, y: 0, width: 36, height: 20 },
      bitmap,
      intactBitmap: bitmap,
      fragments: [left, right],
    };
    joinedScene.runs = [{ kind: 'destructible', glyphs: [joinedGlyph] }];
    joinedScene.artworkFire.burning.set(left, { age: 0, profile });
    const joinedMasks = [];
    const joinedRenderer = { emitSceneFire: (mask) => joinedMasks.push(mask) };
    joinedScene.advanceBurn(dt, joinedRenderer);
    if (
      joinedMasks.length !== 1 ||
      joinedMasks[0].key !== joinedGlyph ||
      joinedMasks[0].pixelWidth !== 72 ||
      joinedMasks[0].pixelHeight !== 40
    )
      throw Error('Attached letter fragments did not produce one connected fire mask');
    joinedScene.advanceBurn(dt, joinedRenderer);
    if (maskReads !== 1) throw Error('Unchanged letter ink was re-read from the canvas each frame');
    joinedScene.carveInk(joinedGlyph, left, { x: 22, y: 10 }, 1);
    joinedScene.advanceBurn(dt, joinedRenderer);
    if (maskReads !== 2) throw Error('Changed letter ink did not refresh its fire mask');
    // A moving fragment refreshes its heat-contact bounds at 30 Hz without
    // slowing the burn age in a 120 Hz game loop.
    const gridScene = new DomCollisions();
    gridScene.dirty = false;
    gridScene.setDestructibleBurnSeconds(Infinity);
    const burningTile = part(20),
      movingTile = part(38);
    gridScene.runs = [
      {
        kind: 'destructible',
        glyphs: [
          { ink: burningTile.ink, fragments: [burningTile] },
          { ink: movingTile.ink, fragments: [movingTile] },
        ],
      },
    ];
    gridScene.artworkFire.burning.set(burningTile, { age: 0, profile });
    let gridUpdates = 0;
    const sync = gridScene.artworkFire.syncBounds.bind(gridScene.artworkFire);
    gridScene.artworkFire.syncBounds = (...args) => {
      gridUpdates++;
      sync(...args);
    };
    for (let i = 0; i < 120; i++) gridScene.advanceBurn(1 / 120, joinedRenderer);
    if (
      gridUpdates !== 30 ||
      Math.abs(gridScene.artworkFire.burning.get(burningTile).age - 1) > 1e-6
    )
      throw Error(
        `Fire spread cadence changed visual progression: ${gridUpdates} bounds refreshes, ` +
          `${gridScene.artworkFire.burning.get(burningTile).age.toFixed(3)}s burn age`,
      );
    movingTile.detached = true;
    movingTile.offset.x = 120;
    for (let i = 0; i < 4; i++) gridScene.advanceBurn(1 / 120, joinedRenderer);
    if (gridScene.artworkFire.measuredBounds(movingTile)?.x !== 158)
      throw Error('Moved fragments retained stale heat-contact bounds');
    // Real burn advancement drives both visible opacity and audio, including slow overrides.
    const perObject = new DomCollisions();
    const slowPiece = part(20);
    perObject.destructibleBurnSeconds = 2;
    const burnRoot = {};
    const burnObject = {
      id: 'slow-artwork',
      target: burnRoot,
      spec: { breakable: true, burnable: { burnSeconds: 20 } },
    };
    const authoredObjects = [burnObject];
    perObject.setPlayground({
      objects: authoredObjects,
      get: (target) => (target === burnRoot ? burnObject : undefined),
      subscribe: () => () => {},
    });
    perObject.runs = [
      {
        kind: 'destructible',
        root: burnRoot,
        glyphs: [slowPiece],
      },
    ];
    perObject.artworkFire.burning.set(slowPiece, { age: 0, profile });
    perObject.advanceBurn(5, renderer);
    assert.equal(
      slowPiece.burnAmount,
      0.25,
      'Resolved burnable lifetime overrides the host and weapon defaults',
    );
    assert.notEqual(slowPiece.burnFinished, true);
    const oldHTMLElement = globalThis.HTMLElement;
    vi.stubGlobal('HTMLElement', class {});
    const otherRoot = {},
      otherPiece = part(900);
    let restoredRanges = 0;
    slowPiece.range = {
      detach() {
        restoredRanges++;
      },
    };
    perObject.runs[0].wrapper = { isConnected: false };
    perObject.runs.push({ root: otherRoot, wrapper: { isConnected: false }, glyphs: [otherPiece] });
    authoredObjects.push({
      id: 'neighbor-fire',
      target: otherRoot,
      spec: { burnable: true },
    });
    perObject.artworkFire.burning.set(otherPiece, { age: 0, profile });
    assert.ok(perObject.burningProximity({ x: 29, y: 10 }) > 0);
    assert.equal(perObject.resetObject('slow-artwork'), true);
    assert.equal(restoredRanges, 1, 'one-object reset releases its old artwork');
    assert.equal(
      perObject.burningProximity({ x: 29, y: 10 }),
      0,
      'reset fire stops its own audio and emissions',
    );
    assert.ok(perObject.burningProximity({ x: 909, y: 10 }) > 0, 'neighbor fire keeps burning');
    if (oldHTMLElement === undefined) delete globalThis.HTMLElement;
    else vi.stubGlobal('HTMLElement', oldHTMLElement);
    for (const burnSeconds of [2, 20]) {
      const fading = new DomCollisions();
      const piece = part(20);
      fading.destructibleBurnSeconds = burnSeconds;
      fading.artworkFire.burning.set(piece, { age: 0, profile });
      const listener = { x: 29, y: 10 };
      const initial = fading.burningProximity(listener);
      for (const progress of [0.25, 0.5, 0.75, 1]) {
        fading.advanceBurn(burnSeconds / 4, renderer);
        const opacity = 1 - progress * progress * (3 - 2 * progress);
        assert.ok(
          Math.abs(fading.burningProximity(listener) / initial - opacity) < 1e-8,
          `${burnSeconds}s burn audio must follow object fade at ${progress}`,
        );
      }
      assert.equal(fading.burningProximity(listener), 0, 'spent fuel is silent');
    }
    // SVG fire may continue after the initiating tile has finished burning.
    const radial = new DomCollisions();
    const glyph = {
      ink: part(20).ink,
      fragments: [],
      fireAge: 10,
      fireBurnSeconds: 10,
      fireSpreadSeconds: 2,
      fireTotalSeconds: 12.2,
    };
    radial.runs = [{ graphic: {}, glyphs: [glyph] }];
    assert.ok(radial.burningProximity({ x: 29, y: 10 }) > 0, 'radial fire retains its own audio');
    glyph.fireAge = 12.2;
    assert.equal(radial.burningProximity({ x: 29, y: 10 }), 0, 'SVG fade ends in silence');
    console.log(
      'Twin tire-style jets, first-impact clipping, ignition, fade, and collision removal passed.',
    );
  }
});
