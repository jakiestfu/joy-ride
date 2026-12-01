import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('logo destruction regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas, Path2D } = require('@napi-rs/canvas');
  try {
    const [
      { DomCollisions },
      { BurnSpriteCache },
      { measureFragments, strikeFragment },
      { joyRideLogo },
      { flamethrowerProfile, vehiclePresets },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/combustion/burn-sprite-cache.ts'),
      import('../packages/engine/src/physics/artwork/artwork-fragments.ts'),
      import('../packages/ui/src/brand/logo.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('Path2D', Path2D);
    vi.stubGlobal('getComputedStyle', () => ({ fill: '#fff1d5', fillRule: 'evenodd' }));
    const box = joyRideLogo.viewBox.split(' ').map(Number);
    const graphic = {
      viewBox: { baseVal: { x: box[0], y: box[1], width: box[2], height: box[3] } },
      querySelectorAll: () => [{ getAttribute: () => joyRideLogo.path }],
    };
    const scene = new DomCollisions();
    scene.preset = vehiclePresets.porsche911997;
    const rect = { x: 0, y: 0, width: 389, height: 250 };
    const glyph = {
      character: '',
      base: rect,
      ink: { ...rect },
      offset: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      spin: 0,
      detached: false,
      impactCooldown: 0,
    };
    const run = {
      graphic,
      color: '#fff1d5',
      font: '10px sans-serif',
      glyphs: [glyph],
      kind: 'destructible',
    };
    measureFragments(run, glyph);
    assert.ok(glyph.fragments.length > 100, 'logo paint becomes destructible fragments');
    const pixels = glyph.bitmap
      .getContext('2d')
      .getImageData(0, 0, glyph.bitmap.width, glyph.bitmap.height).data;
    const coverage =
      pixels.filter((v, i) => i % 4 === 3 && v > 32).length /
      (glyph.bitmap.width * glyph.bitmap.height);
    assert.ok(
      coverage > 0.1 && coverage < 0.5,
      'mask follows painted vector geometry, including transparent space',
    );
    const piece = glyph.fragments.find(
      (p) => p.fireAlpha.filter((alpha) => alpha > 32).length > p.fireAlpha.length * 0.8,
    );
    strikeFragment(glyph, piece, { x: 200, y: 0 }, { x: 1, y: 0 }, 2);
    assert.equal(piece.detached, true);
    assert.ok(piece.bitmap, 'detached logo paint has a real raster shard');
    const origin = {
      x: piece.base.x + piece.offset.x + piece.base.width / 2,
      y: piece.base.y + piece.offset.y + piece.base.height / 2,
    };
    const profile = flamethrowerProfile(vehiclePresets.porsche911997);
    scene.runs = [run];
    scene.dirty = false;
    scene.lastMeasure = performance.now();
    scene.flameContact(origin, origin, 4, profile.ignitionSeconds + 0.01, profile);
    assert.ok(scene.artworkFire.burning.has(piece), 'logo shards use the existing fire simulation');
    scene.artworkFire.burning.get(piece).age = profile.burnSeconds * 0.93;
    const lateFireMasks = [];
    scene.advanceBurn(0.01, { emitSceneFire: (mask) => lateFireMasks.push(mask) });
    assert.ok(
      piece.burnAmount > 0.9 && lateFireMasks.some((mask) => mask.key === piece),
      'logo shards keep emitting fire while their last visible paint fades',
    );
    const attached = glyph.fragments.find((p) => !p.detached && !p.destroyed);
    const before = glyph.intactBitmap.toBuffer('image/png');
    scene.carveInk(
      glyph,
      attached,
      {
        x: attached.base.x + attached.base.width / 2,
        y: attached.base.y + attached.base.height / 2,
      },
      4,
    );
    assert.notDeepEqual(
      before,
      glyph.intactBitmap.toBuffer('image/png'),
      'weapon hits carve the actual logo bitmap',
    );
    scene.artworkFire.burning.set(attached, { age: profile.burnSeconds * 0.93, profile });
    const lateLogoMasks = [];
    scene.advanceBurn(0.01, { emitSceneFire: (mask) => lateLogoMasks.push(mask) });
    assert.ok(
      lateLogoMasks.some((mask) => mask.key === glyph),
      'the attached logo keeps its fire source until its fade is complete',
    );
    assert.ok(
      glyph.fireSpreadSeconds <= 0.25,
      'the SVG uses one quick fire front rather than a slow stagger across the letters',
    );
    const spriteCache = new BurnSpriteCache();
    const source = createCanvas(100, 100);
    const sourceContext = source.getContext('2d');
    sourceContext.fillStyle = '#ffffff';
    sourceContext.fillRect(0, 0, 100, 100);
    const faded = spriteCache.getRadialBurn(
      source,
      { originX: 50, originY: 50, farthest: 100, age: 3.4, spreadSeconds: 1.2, burnSeconds: 4 },
      0,
    );
    const centerAlpha = faded.getContext('2d').getImageData(50, 50, 1, 1).data[3];
    const edgeAlpha = faded.getContext('2d').getImageData(98, 50, 1, 1).data[3];
    assert.ok(centerAlpha < edgeAlpha, 'SVG pixels fade as their fire front passes');
    for (const fragment of glyph.fragments) fragment.burnFinished = true;
    scene.artworkFire.burning.clear();
    glyph.fireAge = glyph.fireTotalSeconds - 0.2;
    const finalLogoMasks = [];
    scene.advanceBurn(0.1, { emitSceneFire: (mask) => finalLogoMasks.push(mask) });
    assert.ok(
      finalLogoMasks.some((mask) => mask.key === glyph) && !glyph.burnFinished,
      'the SVG fire and remaining pixels persist after every tile has finished burning',
    );
    scene.advanceBurn(0.11, { emitSceneFire: () => {} });
    assert.equal(glyph.burnFinished, true, 'the SVG disappears at the end of its own fire clock');
    assert.equal(glyph.intactBitmap, undefined);
    console.log(
      'Logo destruction passed: vector paint mask, real fragments, detached shards, fire ignition and carved weapon damage.',
    );
  } finally {
    delete globalThis.document;
    delete globalThis.MutationObserver;
    delete globalThis.Path2D;
    delete globalThis.getComputedStyle;
  }
});
