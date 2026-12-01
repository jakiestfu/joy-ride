import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

test('raster image paint breaks into visible pieces and can burn', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas, Path2D } = require('@napi-rs/canvas');
  const [
    { DomCollisions },
    { measureFragments, strikeFragment },
    { flamethrowerProfile, vehiclePresets },
  ] = await Promise.all([
    import('../packages/engine/src/physics/dom-collisions.ts'),
    import('../packages/engine/src/physics/artwork/artwork-fragments.ts'),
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
  const image = createCanvas(60, 40);
  const paint = image.getContext('2d');
  paint.fillStyle = '#2456a0';
  paint.fillRect(0, 0, 30, 40);
  const rect = { x: 0, y: 0, width: 60, height: 40 };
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
    graphic: image,
    color: '#fff',
    font: '10px sans-serif',
    glyphs: [glyph],
    kind: 'destructible',
  };
  measureFragments(run, glyph);
  assert.ok(glyph.fragments.length > 0, 'painted image pixels produce fragments');
  assert.ok(
    glyph.fragments.every((piece) => piece.source.x < 30),
    'transparent pixels stay empty',
  );
  const piece = glyph.fragments[0];
  strikeFragment(glyph, piece, { x: 200, y: 0 }, { x: 1, y: 0 }, 2);
  assert.equal(piece.detached, true);
  assert.ok(piece.bitmap, 'detached image fragment keeps its raster paint');
  const scene = new DomCollisions();
  scene.preset = vehiclePresets.porsche911997;
  scene.runs = [run];
  scene.dirty = false;
  scene.lastMeasure = performance.now();
  const contact = {
    x: piece.base.x + piece.base.width / 2,
    y: piece.base.y + piece.base.height / 2,
  };
  const profile = flamethrowerProfile(vehiclePresets.porsche911997);
  scene.flameContact(contact, contact, 4, profile.ignitionSeconds + 0.01, profile);
  assert.ok(scene.artworkFire.burning.has(piece), 'detached image fragments ignite');
  vi.unstubAllGlobals();
});
