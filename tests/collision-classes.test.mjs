import { test, vi } from 'vitest';
test('collision classes regressions', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  {
    const [
      { DomCollisions },
      { sweepCircleRect },
      { Simulation },
      { VehicleDamage },
      { VehicleEntity },
      { resolveVehicleContacts },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/collision/rocket-collision.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/physics/vehicle/vehicle-damage.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/physics/vehicle/vehicle-contacts.ts'),
    ]);
    const rect = (x, y, width = 10, height = 10) => ({ x, y, width, height });
    const body = (box) => ({
      base: box,
      ink: { ...box },
      source: { x: 0, y: 0, width: box.width, height: box.height },
      offset: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      spin: 0,
      detached: false,
      impactCooldown: 0,
    });
    if (sweepCircleRect({ x: 0, y: 0 }, { x: 100, y: 0 }, 2, rect(50, -5)) !== 0.48)
      throw Error('Swept rocket missed a thin wall');
    if (sweepCircleRect({ x: 0, y: 30 }, { x: 100, y: 30 }, 2, rect(50, -5)) !== null)
      throw Error('Swept rocket hit an object outside its path');
    const scene = new DomCollisions();
    scene.dirty = false;
    const pushable = body(rect(50, -5));
    const nearPiece = body(rect(150, -5));
    const farPiece = body(rect(260, -5));
    const ringPiece = body(rect(195, -5));
    const inkContext = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      arc() {},
      clearRect() {},
    };
    scene.runs = [
      { kind: 'pushable', glyphs: [pushable] },
      {
        kind: 'destructible',
        glyphs: [
          {
            ink: rect(150, -5, 120, 10),
            intactBitmap: { getContext: () => inkContext },
            fragments: [nearPiece, ringPiece, farPiece],
          },
        ],
      },
    ];
    scene.walls = [{ rect: rect(25, -5) }];
    const wallHit = scene.rocketImpact({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    if (!wallHit || wallHit.x !== 23 || pushable.detached || nearPiece.detached)
      throw Error('Wall impact damaged an object behind it');
    scene.walls = [];
    const pushHit = scene.rocketImpact({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    if (!pushHit || !pushable.detached || pushable.velocity.x <= 0)
      throw Error('Rocket did not push a movable object outward');
    // Detached pushable text remains an object, but this path begins beyond it.
    const chunkHit = scene.rocketImpact({ x: 125, y: 0 }, { x: 190, y: 0 }, 2);
    if (!chunkHit || !nearPiece.destroyed || !ringPiece.detached || farPiece.detached)
      throw Error('Rocket did not clear its core and throw nearby pieces outward');
    if (
      !scene.artworkFire.burning.has(ringPiece) ||
      scene.artworkFire.burning.has(farPiece) ||
      scene.artworkFire.burning.has(nearPiece)
    )
      throw Error('Rocket blast did not ignite only the surviving destructible debris it threw');
    const rocketFire = [];
    scene.advanceBurn(1 / 60, { emitSceneFire: (mask) => rocketFire.push(mask) });
    if (!rocketFire.some((mask) => mask.key === ringPiece))
      throw Error('Rocket-thrown debris did not emit fire after ignition');
    const bulletScene = new DomCollisions();
    bulletScene.dirty = false;
    const bulletPushable = body(rect(50, -5));
    const chipped = body(rect(150, -5));
    const untouched = body(rect(190, -5));
    let bulletRadius = 0;
    const bulletInk = {
      getContext: () => ({
        save() {},
        restore() {},
        beginPath() {},
        arc(_x, _y, radius) {
          bulletRadius = radius;
        },
        fill() {},
        clearRect() {},
      }),
    };
    bulletScene.runs = [
      { kind: 'pushable', glyphs: [bulletPushable] },
      {
        kind: 'destructible',
        glyphs: [
          { ink: rect(150, -5, 50, 10), intactBitmap: bulletInk, fragments: [chipped, untouched] },
        ],
      },
    ];
    bulletScene.walls = [{ rect: rect(25, -5) }];
    const blocked = bulletScene.bulletImpact({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    if (!blocked || bulletPushable.detached || chipped.detached)
      throw Error('Bullet passed through a wall');
    bulletScene.walls = [];
    bulletScene.bulletImpact({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    if (!bulletPushable.detached) throw Error('Bullet did not push a movable glyph');
    bulletScene.bulletImpact({ x: 125, y: 0 }, { x: 175, y: 0 }, 2);
    if (chipped.detached || untouched.detached || bulletRadius > 10 || bulletRadius < 7)
      throw Error('Machine-gun damage was not localized to a small impact');
    for (let i = 0; i < 2; i++) bulletScene.bulletImpact({ x: 125, y: 0 }, { x: 175, y: 0 }, 2);
    if (
      !chipped.destroyed ||
      untouched.destroyed ||
      !bulletScene.firstProjectileHit({ x: 175, y: 0 }, { x: 215, y: 0 }, 2)
    )
      throw Error('Repeated bullets did not chisel away only the impacted piece');
    const cleared = body(rect(150, -5));
    const remaining = body(rect(170, -5));
    cleared.fireAlpha = new Uint8Array(20 * 20);
    remaining.fireAlpha = new Uint8Array(20 * 20).fill(255);
    const inkScene = new DomCollisions();
    inkScene.dirty = false;
    inkScene.runs = [
      {
        kind: 'destructible',
        glyphs: [{ ink: rect(150, -5, 30, 10), fragments: [cleared, remaining] }],
      },
    ];
    const throughHole = inkScene.firstProjectileHit({ x: 125, y: 0 }, { x: 190, y: 0 }, 2);
    if (throughHole?.piece !== remaining)
      throw Error('Projectile still collided with already cleared ink');
    const loose = body(rect(150, -5));
    loose.detached = true;
    loose.fireAlpha = new Uint8Array(20 * 20).fill(255);
    const looseScene = new DomCollisions();
    looseScene.dirty = false;
    looseScene.runs = [
      { kind: 'destructible', glyphs: [{ ink: rect(150, -5), fragments: [loose] }] },
    ];
    looseScene.rocketImpact({ x: 125, y: 0 }, { x: 190, y: 0 }, 2);
    if (!loose.destroyed) throw Error('Rocket blast did not damage detached destructible debris');
    const multi = new DomCollisions();
    multi.dirty = false;
    multi.lastMeasure = performance.now();
    multi.walls = [{ rect: rect(30, -20, 25, 40) }];
    multi.vehicleMask = () => ({
      lengthM: 1,
      widthM: 0.5,
      alpha: { columns: 5, rows: 5, solid: new Uint8Array(25).fill(1) },
    });
    const renderer = {
      documentScale: () => 100,
      documentPoint: (point) => ({ x: point.x * 100, y: -point.y * 100 }),
      worldFromDocument: (point) => ({ x: point.x / 100, y: -point.y / 100 }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
    };
    const first = new Simulation();
    const second = new Simulation();
    first.body.velocity.x = 12;
    second.body.velocity.x = 12;
    multi.beginStep(renderer, 1 / 120);
    multi.stepVehicle(first, renderer, false, new VehicleDamage(), 'player');
    multi.stepVehicle(second, renderer, false, new VehicleDamage(), 'other-1');
    multi.endStep(1 / 120);
    if (first.body.position.x >= 0 || second.body.position.x >= 0)
      throw Error('Both player and parked vehicles must resolve the same DOM wall');
    if (first.car.health === first.car.maxHealth || second.car.health === second.car.maxHealth)
      throw Error('DOM wall impact must damage both vehicles independently');
    // A fixed navbar's world-space bounds must follow scroll/virtual travel every step,
    // even when the expensive page-wide measurement batch is not due yet.
    const oldWindow = globalThis.window;
    vi.stubGlobal('window', { scrollX: 0, scrollY: 500 });
    try {
      let headerHeight = 84;
      const header = {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: headerHeight }),
      };
      const anchored = new DomCollisions(undefined, () => ({ x: 20, y: 100 }));
      anchored.dirty = false;
      anchored.lastMeasure = performance.now();
      anchored.walls = [{ element: header, rect: rect(0, 0), viewportAnchored: true }];
      anchored.beginStep(renderer, 1 / 120);
      if (JSON.stringify(anchored.wallRects()[0]) !== JSON.stringify(rect(20, 600, 1280, 84)))
        throw Error('Fixed header wall did not follow the current camera coordinates');
      globalThis.window.scrollY = 540;
      headerHeight = 68;
      anchored.beginStep(renderer, 1 / 120);
      if (JSON.stringify(anchored.wallRects()[0]) !== JSON.stringify(rect(20, 640, 1280, 68)))
        throw Error('Navbar wall retained stale bounds after scrolling or resizing');
      if (!anchored.firstProjectileHit({ x: 600, y: 800 }, { x: 600, y: 600 }, 2))
        throw Error('Fixed navigation did not block projectiles');
    } finally {
      vi.stubGlobal('window', oldWindow);
    }
    const alpha = { columns: 5, rows: 5, solid: new Uint8Array(25).fill(1) };
    const mask = { alpha, lengthM: 1, widthM: 0.5 };
    const lead = new VehicleEntity('lead', new Simulation());
    const chase = new VehicleEntity('chase', new Simulation());
    lead.sim.body.position.x = -0.3;
    chase.sim.body.position.x = 0.3;
    lead.sim.body.velocity.x = 6;
    chase.sim.body.velocity.x = -4;
    const impacts = [];
    resolveVehicleContacts(
      [lead, chase],
      renderer,
      () => mask,
      (impact) => impacts.push(impact),
    );
    if (lead.sim.body.position.x >= -0.5 || chase.sim.body.position.x <= 0.5)
      throw Error('Colliding vehicles must separate instead of passing through each other');
    if (lead.sim.body.velocity.x >= 6 || chase.sim.body.velocity.x <= -4)
      throw Error('Contact impulses must change both vehicles’ velocities');
    if (
      lead.sim.car.health >= lead.sim.car.maxHealth ||
      chase.sim.car.health >= chase.sim.car.maxHealth
    )
      throw Error('Both vehicles must take collision damage');
    if (impacts.length !== 1 || impacts[0].speedMps <= 0)
      throw Error('One vehicle pair should produce one impact event');
    const resting = [lead.sim.body.position.x, chase.sim.body.position.x];
    resolveVehicleContacts(
      [lead, chase],
      renderer,
      () => mask,
      (impact) => impacts.push(impact),
    );
    if (lead.sim.body.position.x !== resting[0] || chase.sim.body.position.x !== resting[1])
      throw Error('Separated vehicles should remain stable on subsequent steps');
    const paintedCenter = { columns: 5, rows: 5, solid: new Uint8Array(25) };
    paintedCenter.solid[12] = 1;
    const ghost = new VehicleEntity('ghost', new Simulation());
    ghost.sim.body.position.x = 0.3;
    lead.sim.body.position.x = -0.3;
    lead.sim.body.velocity.x = 0;
    ghost.sim.body.velocity.x = 0;
    const emptyOutlinePosition = lead.sim.body.position.x;
    resolveVehicleContacts([lead, ghost], renderer, () => ({ ...mask, alpha: paintedCenter }));
    if (lead.sim.body.position.x !== emptyOutlinePosition)
      throw Error('Transparent parts of vehicle images must not collide');
    lead.dispose();
    chase.dispose();
    ghost.dispose();
    console.log('Swept walls, car-to-car impacts, rocket core damage, and local debris passed.');
  }
});
