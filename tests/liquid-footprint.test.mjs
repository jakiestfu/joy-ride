import assert from 'node:assert/strict';
import { test } from 'vitest';
import { rasterizeLiquidFootprint } from '../packages/engine/src/rendering/fluid/liquid-footprint.ts';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids.ts';
import { elementRadii } from '../packages/engine/src/physics/dom-collisions/contact/element-shape.ts';
import { elementShapeContains } from '../packages/engine/src/rendering/scene/element-shape.ts';

test('a rounded authored footprint seeds one live liquid field and can be retired', () => {
  const shape = elementRadii(120, 80, ['24px', '24px', '24px', '24px']);
  const center = { x: 60, y: 40 };
  const contains = (point) => elementShapeContains(shape, { x: point.x, y: point.y });
  const { mask, coverage } = rasterizeLiquidFootprint(128, center, 160, contains);
  const bounded = rasterizeLiquidFootprint(128, center, 160, contains, {
    left: 0,
    top: 0,
    right: 120,
    bottom: 80,
  });
  assert.deepEqual(bounded.mask, mask, 'clipped sampling retains antialiased outline pixels');
  assert.equal(bounded.coverage, coverage);
  const at = (x, y) => mask[y * 128 + x];
  assert.equal(at(16, 32), 0, 'rounded corner starts dry');
  assert.ok(at(64, 32) > 0, 'top edge starts wet');
  assert.ok(at(64, 64) > 0, 'center starts wet');
  assert.ok(coverage > 0.3 && coverage < 0.4, 'only the authored outline is seeded');

  const liquids = new GroundLiquids();
  let disposed = 0;
  let nextId = 0;
  let received;
  let requestedResolution;
  liquids.create = (_kind, _color, point, pixelsPerMeter, profile, resolution) => {
    requestedResolution = resolution;
    const field = {
      id: ++nextId,
      kind: 'paint',
      color: [224, 49, 57],
      center: point,
      pixelsPerMeter,
      resolution: 128,
      extentM: 4,
      fluid: {
        seedMask: (...args) => (received = args),
        pour() {
          this.hasDeposits = true;
        },
        hasDeposits: false,
        densityAt: () => 1,
        offsetAt: () => ({ x: 0, y: 0 }),
        setCellSize() {},
        configure() {},
        removeSeed() {},
        grow: () => 128,
        dispose: () => disposed++,
      },
      poured: 0,
      elementProfile: profile,
    };
    liquids.fields.push(field);
    return field;
  };
  const profile = { opacity: 0.4, deformation: 2, distanceM: 12 };
  assert.equal(
    liquids.seedShape('card', 'paint', [224, 49, 57], center, 120, 28, contains, profile),
    true,
  );
  assert.equal(liquids.fields.length, 1);
  assert.ok(requestedResolution >= 384, 'authored outlines are sampled above CSS pixel resolution');
  assert.deepEqual(liquids.fields[0].elementProfile, profile);
  assert.equal(received[0].length, 128 * 128);
  const firstMask = received[0];
  assert.equal(
    liquids.seedShape('oil', 'oil', [5, 8, 9], center, 120, 28, contains, profile),
    true,
  );
  assert.deepEqual(received[0], firstMask, 'all liquid kinds begin with the same element shape');
  liquids.removeSeed('oil');
  assert.ok(liquids.fields[0].extentM > 120 / 28, 'flow has room beyond the outline');
  liquids.emit('paint', center, 28, 1, 0.2, { x: 0, y: 0 }, [224, 49, 57]);
  assert.equal(liquids.fields.length, 1, 'a later pour joins the authored liquid shape');
  liquids.removeSeed('card');
  assert.equal(liquids.fields.length, 1, 'removing the element preserves deposited liquid');
  assert.equal(liquids.fields[0].seedKey, undefined);
  assert.equal(disposed, 1);

  const directMask = new Uint8Array(128 * 128);
  directMask[64 * 128 + 64] = 255;
  assert.equal(
    liquids.seedShape(
      'clipped-svg',
      'paint',
      [224, 49, 57],
      center,
      120,
      28,
      () => {
        throw new Error('SVG point testing should be skipped');
      },
      profile,
      () => ({ mask: directMask, coverage: 1 / directMask.length }),
    ),
    true,
  );
  assert.equal(
    received[0],
    directMask,
    'clipped SVG coverage is used without per-pixel DOM queries',
  );
});
