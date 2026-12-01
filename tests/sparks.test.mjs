import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { webgl } from './helpers/webgl.mjs';

test('pickup motes preserve independent colors, momentum, checkpoints, and round render paths', async () => {
  const { Sparks } = await import('../packages/engine/src/rendering/weapons/sparks.ts');
  const sparks = new Sparks(() => 0.5);
  const blue = [0.1, 0.55, 1];
  const violet = [0.7, 0.2, 1];
  const point = { x: 50, y: 60 };
  const inherited = { x: 300, y: 0 };
  const direction = { x: 1, y: 0 };
  const count = sparks.pickup(point, inherited, direction, blue, 28, 1);
  assert.equal(count, 10);
  assert.equal(sparks.count, count);
  assert(sparks.particles.every((particle) => particle.kind === 5));
  const meanVelocity = sparks.particles.reduce(
    (total, particle) => ({
      x: total.x + particle.velocity.x / count,
      y: total.y + particle.velocity.y / count,
    }),
    { x: 0, y: 0 },
  );
  assert(
    meanVelocity.x > 0 && meanVelocity.x < inherited.x * 0.5 && Math.abs(meanVelocity.y) < 1e-6,
    'world-space emission follows the intercept at a small fraction of contact speed',
  );
  assert(sparks.particles.some((particle) => particle.point.y < point.y));
  assert(sparks.particles.some((particle) => particle.point.y > point.y));
  sparks.pickup(point, { x: 0, y: 0 }, direction, violet, 28, 1);
  blue[0] = 1;
  assert.deepEqual(sparks.particles[0].color, [0.1, 0.55, 1], 'emission owns its color');
  assert.deepEqual(
    sparks.particles[count].color,
    violet,
    'simultaneous colors do not replace a shared palette',
  );
  const saved = sparks.captureState();
  const reference = new Sparks(() => 0.5);
  reference.restoreState(saved);
  const car = {
    mask: { columns: 10, rows: 10, solid: new Uint8Array(100).fill(1) },
    shape: {
      center: point,
      forward: direction,
      side: { x: 0, y: 1 },
      halfLength: 100,
      halfWidth: 100,
    },
  };
  sparks.step(1 / 60, { walls: [], car });
  reference.step(1 / 60);
  assert.deepEqual(
    sparks.captureState().particles,
    reference.captureState().particles,
    'pickup motes can pass over the vehicle without metal-fragment collision response',
  );
  assert.equal(saved.particles[0].age, 0, 'checkpoints do not alias live particles');
  sparks.reset();
  sparks.restoreState(saved);
  assert.deepEqual(
    sparks.captureState().particles,
    saved.particles,
    'restoration retains each color and path',
  );
  let rendered;
  sparks.gpu = {
    draw(_context, particles) {
      rendered = particles;
    },
    clear() {},
  };
  sparks.draw({}, (position) => ({ ...position }), 1, { width: 400, height: 300 });
  assert(
    rendered.every(
      (particle) => particle.start.x === particle.end.x && particle.start.y === particle.end.y,
    ),
    'fast inherited momentum does not stretch round motes into electrical needles',
  );
  assert.deepEqual(rendered[0].color, [0.1, 0.55, 1]);
  assert.deepEqual(rendered[count].color, violet);
  sparks.step(0.05);
  sparks.step(0.05);
  sparks.step(0.05);
  sparks.step(0.05);
  const below = sparks.captureState().particles;
  const meanTravel =
    below
      .slice(0, count)
      .reduce(
        (sum, particle, index) => sum + particle.point.x - saved.particles[index].point.x,
        0,
      ) / count;
  assert(
    meanTravel > 0 && meanTravel < inherited.x * 0.2 * 0.6,
    'emitted particles stay behind as the vehicle travels through the world',
  );
  assert(
    below.every((particle) => particle.size <= 1.2),
    'pickup motes use small point sizes at normal driving scale',
  );
  sparks.draw(
    {},
    (position) => ({ x: position.x * 2, y: -position.y * 2 }),
    1,
    { width: 400, height: 300 },
    2,
  );
  assert(
    rendered.every(
      (particle, index) =>
        particle.end.x === below[index].point.x * 2 && particle.end.y === -below[index].point.y * 2,
    ),
    'particles project their independent world positions exactly, with no screen-space lift or vehicle attachment',
  );

  sparks.setEnabled(false);
  assert.equal(sparks.pickup(point, inherited, direction, violet, 28, 1), 0);
  assert.equal(sparks.count, 0);
  sparks.setEnabled(true);
  for (let i = 0; i < 40; i++) sparks.pickup(point, inherited, direction, violet, 28, 1);
  assert.equal(sparks.count, 360, 'pickup effects share the existing bounded particle budget');
  for (let i = 0; i < 48; i++) sparks.step(1 / 60);
  assert.equal(
    sparks.count,
    0,
    'pickup motes release all simulation state within eight tenths of a second',
  );
  assert.equal(sparks.pickup(point, inherited, direction, [1, NaN, 0], 28, 1), 0);
  assert.equal(sparks.pickup(point, inherited, direction, violet, 0, 1), 0);
  assert.equal(sparks.pickup(point, inherited, direction, violet, 28, Infinity), 0);
});

test('pickup GPU instances upload independent RGB alongside existing spark kinds', async () => {
  const { WebGLSparks } = await import('../packages/engine/src/rendering/weapons/webgl-sparks.ts');
  const gl = Object.assign(
    webgl({
      attributes: [
        { name: 'aStart', type: 0x8b50 },
        { name: 'aEnd', type: 0x8b50 },
        { name: 'aMotion', type: 0x8b50 },
        { name: 'aStyle', type: 0x8b52 },
        { name: 'aSeed', type: 0x1406 },
        { name: 'aColor', type: 0x8b51 },
      ],
    }),
    {
      DYNAMIC_DRAW: 0x88e8,
      SCISSOR_TEST: 0x0c11,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      ONE: 1,
      TRIANGLES: 4,
      enable() {},
      disable() {},
      scissor() {},
      blendFuncSeparate() {},
      drawArraysInstanced: vi.fn(),
      getExtension: () => null,
    },
  );
  const canvas = { width: 0, height: 0, getContext: () => gl, addEventListener() {}, remove() {} };
  vi.stubGlobal('document', { createElement: () => canvas });
  const renderer = new WebGLSparks();
  const particle = {
    start: { x: 40, y: 40 },
    end: { x: 40, y: 40 },
    motion: { x: 100, y: 0 },
    age: 0.05,
    life: 0.3,
    size: 1.3,
    kind: 5,
    seed: 0.4,
  };
  try {
    renderer.draw(
      { drawImage() {} },
      [
        { ...particle, color: [0.1, 0.5, 1] },
        { ...particle, color: [0.8, 0.2, 1] },
        { ...particle, kind: 0 },
      ],
      1,
      { width: 300, height: 200 },
    );
    const data = gl.calls.find((call) => call[0] === 'bufferData')[2];
    const close = (actual, expected) =>
      actual.forEach((value, i) => assert(Math.abs(value - expected[i]) < 1e-6));
    close([...data.slice(11, 14)], [0.1, 0.5, 1]);
    close([...data.slice(25, 28)], [0.8, 0.2, 1]);
    close([...data.slice(39, 42)], [1, 1, 1]);
    assert.equal(data[9], 5);
    assert.equal(data[37], 0, 'metal-fragment style remains independent of pickup color');
    assert.equal(gl.drawArraysInstanced.mock.calls[0][3], 3, 'all kinds share one GPU batch');
  } finally {
    renderer.dispose();
  }
});
test('sparks regressions', async () => {
  {
    const { Sparks, sparkIntensity, sparkDeflection } =
      await import('../packages/engine/src/rendering/weapons/sparks.ts');
    const base = { point: { x: 100, y: 100 }, normal: { x: -1, y: 0 }, pixelsPerMeter: 30 };
    const direct = { ...base, velocity: { x: 360, y: 0 } };
    const soft = { ...base, velocity: { x: 30, y: 0 } };
    const scrape = { ...base, velocity: { x: 120, y: 360 } };
    const wallSlide = {
      ...base,
      velocity: { x: 0, y: 360 },
      wall: { x: 100, y: 0, width: 10, height: 200 },
    };
    if (sparkIntensity(soft) !== 0 || sparkIntensity(direct) < 0.9)
      throw new Error('Solid wall hits did not produce a speed-scaled shower');
    if (sparkIntensity(wallSlide) <= 0)
      throw new Error('Sustained wall contact did not spark while sliding');
    if (sparkIntensity(scrape) <= 0) throw new Error('Fast glancing collision did not spark');
    const direction = sparkDeflection(scrape);
    if (
      direction.x >= 0 ||
      direction.y <= 0 ||
      Math.abs(Math.hypot(direction.x, direction.y) - 1) > 1e-6
    )
      throw new Error('Sparks did not deflect along and away from the struck surface');
    const angled = sparkDeflection({ ...scrape, carNormal: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } });
    if (angled.x < 0.15 || angled.y < 0.8)
      throw new Error('Sparks did not bisect the angled car and wall surfaces');
    const sparks = new Sparks(() => 0.5);
    const headOn = new Sparks(() => 0.5);
    const directCount = headOn.emit(direct);
    if (directCount < 90 || headOn.count !== directCount || headOn.emit(soft) !== 0)
      throw new Error('Head-on hit did not create a bounded, substantial spark burst');
    const emitted = sparks.emit(scrape);
    if (emitted < 75 || sparks.count !== emitted)
      throw new Error('Scraping contact did not create a bounded spark shower');
    const bullet = new Sparks(() => 0.5);
    bullet.emitBulletImpact({ x: 98, y: 100 }, { x: 400, y: 0 });
    if (bullet.count < 40) throw new Error('Bullet impact did not produce a dense metal shower');
    sparks.step(1 / 60);
    if (
      sparks.particles.some(
        (particle) =>
          !Number.isFinite(particle.point.x) ||
          !Number.isFinite(particle.point.y) ||
          particle.point.x > 102,
      )
    )
      throw new Error('Spark particles escaped the impact surface');
    const channel = new Sparks(() => 0.5);
    const wall = { x: 100, y: -100, width: 20, height: 1000 };
    const car = {
      mask: { columns: 20, rows: 20, solid: new Uint8Array(400).fill(1) },
      shape: {
        center: { x: 92, y: 100 },
        forward: { x: 1, y: 0 },
        side: { x: 0, y: 1 },
        halfLength: 5,
        halfWidth: 90,
      },
    };
    channel.emit({ ...scrape, point: { x: 98, y: 100 }, wall, carNormal: { x: 1, y: 0 } });
    const positions = [];
    for (let frame = 0; frame < 13; frame++) {
      channel.step(1 / 60, { walls: [wall], car });
      if (channel.count) positions.push(channel.particles[0].point.x);
    }
    const leftmost = Math.min(...positions);
    if (
      positions.some((x) => x < 96.5 || x > 100.5) ||
      leftmost > 98 ||
      positions.at(-1) <= leftmost + 0.3
    )
      throw new Error(`Sparks did not rebound between the car and wall: ${positions.join(', ')}`);
    const thinWall = { x: 100, y: 0, width: 2, height: 200 };
    const fast = new Sparks(() => 0.5);
    fast.emit({
      point: { x: 101, y: 100 },
      wall: thinWall,
      velocity: { x: 450, y: 600 },
      normal: { x: -1, y: 0 },
      pixelsPerMeter: 30,
    });
    fast.step(0.05, { walls: [thinWall] });
    if (fast.particles.some((particle) => particle.point.x >= thinWall.x))
      throw Error('Fast sparks crossed a thin wall instead of rebounding on its entry face');
    const swept = new Sparks(() => 0.5);
    swept.emitExplosion({ x: 95, y: 100 }, { x: 1, y: 0 }, 30);
    swept.particles = [swept.particles[0]];
    swept.particles[0].point = { x: 95, y: 100 };
    swept.particles[0].velocity = { x: 900, y: 0 };
    swept.step(0.05, { walls: [thinWall] });
    if (swept.particles[0].point.x >= thinWall.x)
      throw Error('A spark crossed entirely through a thin wall in one substep');
    const blast = new Sparks(() => 0.5);
    const fragments = blast.emitExplosion({ x: 40, y: 40 }, { x: 1, y: 0 }, 30);
    if (fragments < 30 || blast.count !== fragments)
      throw new Error('Rocket explosion did not emit a radial spark shower');
    blast.step(1 / 60);
    if (
      !blast.particles.some((particle) => particle.point.x > 40) ||
      !blast.particles.some((particle) => particle.point.x < 40)
    )
      throw new Error('Rocket sparks did not spread radially');
    const embers = new Sparks(() => 0.5);
    const mask = {
      key: {},
      alpha: Uint8Array.of(255),
      pixelWidth: 1,
      pixelHeight: 1,
      x: 10,
      y: 20,
      width: 8,
      height: 12,
      origin: { x: 14, y: 26 },
      age: 0.2,
      farthest: 12,
      spreadSeconds: 0.2,
      burnSeconds: 1,
    };
    embers.emitFire(mask, 1 / 10);
    if (embers.count !== 1 || embers.particles[0].kind !== 2)
      throw new Error('Burning ink did not emit a GPU ember');
    const localEmbers = new Sparks(() => 0.5);
    localEmbers.emitFire(
      {
        ...mask,
        alpha: new Uint8Array(64 * 64).fill(255),
        pixelWidth: 64,
        pixelHeight: 64,
        x: 0,
        y: 0,
        width: 96,
        height: 96,
        origin: { x: 48, y: 48 },
        fixedRadius: 10,
        spreadSeconds: 0,
        age: 0.19,
        burnSeconds: 0.8,
      },
      1 / 10,
    );
    if (
      localEmbers.count !== 1 ||
      Math.hypot(localEmbers.particles[0].point.x - 48, localEmbers.particles[0].point.y - 48) > 10
    )
      throw new Error('Object embers escaped the active ignition area');
    const emberOrigin = { ...embers.particles[0].point };
    embers.step(1 / 60);
    if (
      embers.particles[0].point.x !== emberOrigin.x ||
      embers.particles[0].point.y !== emberOrigin.y ||
      embers.particles[0].age <= 0
    )
      throw new Error('Ember path moved on the CPU instead of aging for the GPU');
    sparks.setEnabled(false);
    if (sparks.count !== 0 || sparks.emit(scrape) !== 0)
      throw new Error('Turning sparks off did not clear or suppress particles');
    sparks.setEnabled(true);
    if (sparks.emit(scrape) === 0) throw new Error('Sparks did not resume when enabled');
    for (let frame = 0; frame < 40; frame++) sparks.step(1 / 60);
    if (sparks.count !== 0) throw new Error('Cooled sparks were retained');
    console.log(
      'Impact angle, collision, radial burst, fire embers, toggle, and lifetime checks passed.',
    );
  }
});

test('pickup motes follow the entrance trajectory at a slower speed for any intercept angle', async () => {
  const { Sparks } = await import('../packages/engine/src/rendering/weapons/sparks.ts');
  for (const angle of [Math.PI, Math.PI / 2, -0.8, 2.3]) {
    let seed = 0;
    const sparks = new Sparks(() => (seed++ * 0.61803398875) % 1);
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const speed = 280;
    sparks.pickup(
      { x: 50, y: 60 },
      { x: direction.x * speed, y: direction.y * speed },
      direction,
      [0.1, 0.6, 1],
      28,
      0.6,
    );
    for (const particle of sparks.captureState().particles) {
      const travel = Math.hypot(particle.velocity.x, particle.velocity.y);
      const along = particle.velocity.x * direction.x + particle.velocity.y * direction.y;
      const sideways = particle.velocity.x * direction.y - particle.velocity.y * direction.x;
      assert(
        travel >= speed * 0.15 && travel <= speed * 0.25,
        'motes move substantially slower than the vehicle contact',
      );
      assert(
        along > 0 && Math.abs(sideways) < along * 0.11,
        'the wind trail follows the actual entrance path instead of radiating from the body',
      );
    }
    const before = sparks.captureState();
    sparks.step(0.05);
    sparks.step(0.05);
    const after = sparks.captureState();
    assert(
      after.particles.every(
        (particle, i) =>
          (particle.point.x - before.particles[i].point.x) * direction.x +
            (particle.point.y - before.particles[i].point.y) * direction.y >
          0,
      ),
    );
  }
});
