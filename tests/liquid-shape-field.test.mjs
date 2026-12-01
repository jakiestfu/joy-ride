import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { LiquidShapeField } from '../packages/engine/src/rendering/fluid/liquid-shape-field.ts';
import { LiquidFire } from '../packages/engine/src/rendering/fluid/liquid-fire.ts';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids.ts';
import {
  liquidAppearance,
  presentLiquidPixel,
} from '../packages/engine/src/rendering/fluid/liquid-material-presentation.ts';

test('ordinary authored paint keeps its exact CSS color while variants derive a finish', () => {
  const red = [224, 49, 57];
  assert.deepEqual(presentLiquidPixel(liquidAppearance('paint'), red, 12, 14, 1, 0), red);
  assert.notDeepEqual(
    presentLiquidPixel(liquidAppearance('iridescent-oil'), red, 12, 14, 1, 0),
    red,
  );
});

function field(kind = 'paint') {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, remove() {} }) });
  const shape = new LiquidShapeField(kind, 64, 64, [224, 49, 57]);
  shape.setCellSize(1);
  const mask = new Uint8Array(64 * 64);
  for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) mask[y * 64 + x] = 255;
  shape.seedMask(mask, 1, 1);
  return shape;
}

test('the authored shape stays still until contact, then its edge pulls into dry space', () => {
  try {
    const shape = field();
    assert.equal(shape.densityAt({ x: 49, y: 32 }), 0);
    const initial = shape.inspectState().volume;
    shape.step(1 / 30);
    assert.equal(shape.inspectState().volume, initial, 'idle simulation does not enlarge a pool');
    shape.drag({ x: 40, y: 32 }, { x: 55, y: 32 }, 1 / 30, 6);
    assert.ok(
      shape.densityAt({ x: 49, y: 32 }) > 0.1,
      'the pulled contour extends past the original edge',
    );
    const pulled = shape.densityAt({ x: 49, y: 32 });
    for (let frame = 0; frame < 120; frame++) shape.step(1 / 30);
    assert.ok(
      shape.densityAt({ x: 49, y: 32 }) > pulled * 0.4,
      'outline pull remains after spring settles',
    );
    assert.equal(shape.moving, false, 'native text can return to its rest position');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('an unlit puddle does not scan its entire bitmap on each liquid tick', () => {
  try {
    const shape = field();
    const original = shape.alphaAt;
    let reads = 0;
    shape.alphaAt = function (index) {
      reads++;
      return original.call(this, index);
    };
    for (let tick = 0; tick < 30; tick++) shape.step(1 / 30);
    assert.equal(reads, 0, 'idle paint needs no per-cell burn or transport work');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a stationary spinning tire throws droplets behind every liquid', () => {
  try {
    for (const kind of ['paint', 'oil', 'water']) {
      const shape = field(kind);
      shape.spray({ x: 32, y: 32 }, { x: -1, y: 0 }, 6, 0.3, 1.5);
      const drops = shape.captureState().drops;
      assert.ok(drops.length > 0, `${kind} produces splatter at burnout speed`);
      assert.ok(
        drops.every((drop) => drop.point.x < 32),
        `${kind} droplets travel rearward`,
      );
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test('water spray settles out while paint and oil splatter remain', () => {
  try {
    for (const kind of ['water', 'paint', 'oil']) {
      const shape = field(kind);
      shape.spray({ x: 32, y: 32 }, { x: -1, y: 0 }, 6, 1);
      for (let frame = 0; frame < 21; frame++) shape.step(1 / 30);
      assert.equal(shape.hasSplatter, kind !== 'water');
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test('settled spray survives the droplet cap and a checkpoint', () => {
  vi.stubGlobal('document', {
    createElement: () => createCanvas(1, 1),
  });
  try {
    const shape = new LiquidShapeField('paint', 64, 64, [224, 49, 57]);
    const render = () => {
      const canvas = createCanvas(400, 200);
      shape.draw(canvas.getContext('2d'));
      return canvas;
    };
    const alphaInFirstSpray = (canvas) => {
      const image = canvas.getContext('2d').getImageData(0, 0, 70, 80).data;
      let alpha = 0;
      for (let index = 3; index < image.length; index += 4) alpha += image[index];
      return alpha;
    };
    shape.spray({ x: 40, y: 40 }, { x: -1, y: 0 }, 3, 20);
    const firstAlpha = alphaInFirstSpray(render());
    assert.ok(firstAlpha > 0, 'initial rear spray reaches dry ground');
    for (let index = 0; index < 100; index++) shape.spray({ x: 180, y: 100 }, { x: 1, y: 0 }, 3, 5);
    assert.equal(shape.captureState().drops.length, 1200);
    assert.equal(alphaInFirstSpray(render()), firstAlpha, 'older paint remains on the ground');
    const saved = shape.captureState();
    const restored = new LiquidShapeField('paint', 64, 64, [224, 49, 57]);
    restored.restoreState(saved);
    const checkpoint = createCanvas(400, 200);
    restored.draw(checkpoint.getContext('2d'));
    assert.equal(alphaInFirstSpray(checkpoint), firstAlpha, 'checkpoint keeps settled spray');
    saved.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a stationary tire in a puddle keeps a live splash contact', () => {
  try {
    const shape = field('paint');
    const liquids = new GroundLiquids();
    liquids.fields = [
      {
        id: 1,
        kind: 'paint',
        color: [224, 49, 57],
        center: { x: 32, y: 32 },
        pixelsPerMeter: 1,
        resolution: 64,
        extentM: 64,
        fluid: shape,
        poured: 1,
      },
    ];
    const point = { x: 32, y: 32 };
    liquids.step(1 / 30, [{ point, velocity: { x: 0, y: 0 }, radiusPx: 6, slip: 5 }]);
    assert.equal(liquids.wheelContacts[0].splashFieldId, 1);
    assert.equal(liquids.splatter(0, point, { x: -1, y: 0 }, 6, 0.3), true);
    assert.ok(shape.captureState().drops.some((drop) => drop.point.x < point.x));
  } finally {
    vi.unstubAllGlobals();
  }
});

test('oil fuel reaches zero when its fire finishes', () => {
  try {
    const oil = field('oil');
    const fire = new LiquidFire(
      oil.captureFuel(),
      64,
      { x: 0, y: 0, width: 64, height: 64 },
      2,
      1,
      1,
    );
    for (let index = 0; index < fire.fuel.length; index++) {
      if (fire.fuel[index] < 0.035) continue;
      fire.starts[index] = 0;
      fire.ends[index] = 2;
    }
    for (let tick = 1; tick <= 60; tick++) {
      fire.update(tick / 30, 1 / 30);
      oil.step(1 / 30, 0, [], fire);
    }
    assert.ok(
      oil.captureFuel().every((value) => value < 0.035),
      'a completed oil fire has no visible fuel to reignite',
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

test('burning oil does not redraw when decay has not changed a fuel pixel', () => {
  try {
    const oil = field('oil');
    const revision = oil.shapeRevision;
    oil.step(1 / 30, 0, [], { size: 16, rates: new Float32Array(16 * 16).fill(0.01) });
    assert.equal(oil.shapeRevision, revision);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('entering a liquid leaves its leading edge unchanged for every material', () => {
  try {
    for (const kind of ['paint', 'oil', 'water']) {
      for (const [from, to] of [
        [
          { x: 9, y: 32 },
          { x: 23, y: 32 },
        ],
        [
          { x: 55, y: 32 },
          { x: 41, y: 32 },
        ],
      ]) {
        const shape = field(kind);
        const before = shape.captureState();
        const revision = shape.shapeRevision;
        shape.drag(from, to, 1 / 30, 6);
        const after = shape.captureState();
        assert.ok(
          after.outline.every((value, index) => value === before.outline[index]),
          `${kind} outline does not pull on entry`,
        );
        assert.ok(
          after.spring.every((value, index) => value === before.spring[index]),
          `${kind} surface does not ripple on entry`,
        );
        assert.equal(shape.shapeRevision, revision, `${kind} contact does not mutate the field`);
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test('emission grows the same shape with a continuous tapered sweep', () => {
  try {
    const shape = field();
    shape.pour(0.2, 1, { x: 55, y: 32 }, 3, { x: 0, y: 0 }, [224, 49, 57], { x: 47, y: 32 }, 6);
    assert.ok(shape.densityAt({ x: 51, y: 32 }) > 0.9, 'the join has no dry segments');
    assert.ok(
      shape.densityAt({ x: 53, y: 36 }) < shape.densityAt({ x: 49, y: 36 }),
      'the footprint tapers along the sweep',
    );
    const before = shape.captureState();
    const grown = shape.grow(1.5);
    assert.equal(grown, 96);
    assert.ok(
      shape.densityAt({ x: 51 + 16, y: 32 + 16 }) > 0.9,
      'growth keeps existing coverage at its world position',
    );
    shape.restoreState(before);
    assert.ok(shape.densityAt({ x: 51, y: 32 }) > 0.9, 'a checkpoint restores the same shape');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('presentation redraws only the occupied region without clipping a pulled edge', () => {
  const uploads = [];
  const crops = [];
  const surface = {
    clearRect() {},
    beginPath() {},
    arc() {},
    ellipse() {},
    setTransform() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    stroke() {},
    fill() {},
    createImageData: (width, height) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: (image, x, y) => uploads.push({ image, x, y }),
  };
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => surface, remove() {} }),
  });
  try {
    const shape = new LiquidShapeField('paint', 64, 64, [224, 49, 57]);
    shape.setCellSize(1);
    const mask = new Uint8Array(64 * 64);
    for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) mask[y * 64 + x] = 255;
    shape.seedMask(mask, 1, 1);
    const context = { drawImage: (...args) => crops.push(args) };
    shape.draw(context);
    assert.ok(uploads[0].image.width < 64, 'the empty margin is not regenerated');
    assert.equal(
      uploads[0].image.data[
        ((32 - uploads[0].y) * uploads[0].image.width + 32 - uploads[0].x) * 4 + 3
      ],
      255,
    );
    assert.equal(crops[0].length, 9, 'the canvas blit uses the occupied crop');

    shape.drag({ x: 40, y: 32 }, { x: 55, y: 32 }, 1 / 30, 6);
    shape.draw(context);
    const pulled = uploads.at(-1);
    assert.ok(pulled.x <= 49 && pulled.x + pulled.image.width > 49);
    assert.ok(
      pulled.image.data[((32 - pulled.y) * pulled.image.width + 49 - pulled.x) * 4 + 3] > 0,
    );
    const priorUploads = uploads.length;
    shape.spray({ x: 46, y: 32 }, { x: 1, y: 0 }, 5, 1);
    shape.draw(context);
    assert.equal(uploads.length, priorUploads, 'splatters do not rerasterize the wet shape');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('incremental paint updates match a fresh full raster after deformation and pigment mixing', () => {
  const canvases = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        pixels: new Uint8ClampedArray(128 * 128 * 4),
        uploads: [],
        remove() {},
        getContext() {
          return {
            createImageData: (width, height) => ({
              width,
              height,
              data: new Uint8ClampedArray(width * height * 4),
            }),
            clearRect: (left, top, width, height) => {
              for (let y = Math.max(0, top); y < Math.min(128, top + height); y++)
                for (let x = Math.max(0, left); x < Math.min(128, left + width); x++)
                  canvas.pixels.fill(0, (y * 128 + x) * 4, (y * 128 + x + 1) * 4);
            },
            putImageData: (image, left, top) => {
              canvas.uploads.push(image.width * image.height);
              for (let y = 0; y < image.height; y++)
                for (let x = 0; x < image.width; x++) {
                  const at = (y * image.width + x) * 4;
                  canvas.pixels.set(
                    image.data.subarray(at, at + 4),
                    ((y + top) * 128 + x + left) * 4,
                  );
                }
            },
          };
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  });
  try {
    const shape = new LiquidShapeField('paint', 128, 128, [224, 49, 57]);
    shape.setCellSize(1);
    const mask = new Uint8Array(128 * 128);
    for (let y = 32; y < 96; y++) for (let x = 32; x < 96; x++) mask[y * 128 + x] = 255;
    shape.seedMask(mask, 1, 1);
    const context = { drawImage() {} };
    shape.draw(context);
    const initialPixels = canvases[0].uploads.at(-1);
    shape.drag({ x: 82, y: 64 }, { x: 106, y: 64 }, 1 / 30, 6);
    shape.step(1 / 30);
    shape.draw(context);
    assert.ok(
      canvases[0].uploads.at(-1) < initialPixels,
      'a local tire pull does not regenerate the entire authored paint shape',
    );
    shape.transferPigment({ x: 88, y: 62 }, { x: 103, y: 65 }, 6, [43, 110, 220], 0.45);
    shape.step(1 / 30);
    shape.draw(context);
    for (let frame = 0; frame < 12; frame++) {
      shape.step(1 / 30);
      shape.draw(context);
    }
    const reference = new LiquidShapeField('paint', 128, 128, [224, 49, 57]);
    reference.restoreState(shape.captureState());
    reference.draw(context);
    assert.deepEqual(canvases[0].pixels, canvases[1].pixels);
  } finally {
    vi.unstubAllGlobals();
  }
});
