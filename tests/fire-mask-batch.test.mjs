import assert from 'node:assert/strict';
import { test } from 'vitest';
import { FireMaskBatch } from '../packages/engine/src/rendering/fire/fire-mask-batch.ts';

const fragment = (x, y, age = 0.4) => ({
  key: {},
  alpha: new Uint8Array(16).fill(255),
  pixelWidth: 4,
  pixelHeight: 4,
  x,
  y,
  width: 4,
  height: 4,
  origin: { x: x + 2, y: y + 2 },
  age,
  farthest: 4,
  spreadSeconds: 0,
  burnSeconds: 1,
});

test('small burning fragments retain their silhouettes in a reusable GPU mask', () => {
  const batch = new FireMaskBatch();
  const masks = Array.from({ length: 64 }, (_, index) =>
    fragment(10 + (index % 8) * 6, 20 + Math.floor(index / 8) * 6),
  );
  assert.equal(batch.combine(masks.slice(0, 63), 100, 100).length, 63);
  const [combined] = batch.combine(masks, 100, 100);
  assert.equal(combined.pixelWidth, 50);
  assert.equal(combined.pixelHeight, 50);
  assert.ok(combined.alpha[11 * 50 + 6] > 0, 'first fragment survives rasterization');
  assert.ok(combined.alpha[32 * 50 + 27] > 0, 'last fragment survives rasterization');
  assert.equal(combined.alpha[0], 0, 'empty space remains unlit');
  const [next] = batch.combine(masks, 100, 100);
  assert.equal(next.key, combined.key, 'GPU texture identity is stable');
  assert.equal(next.alpha, combined.alpha, 'pixel storage is reused');
  assert.equal(next.revision, combined.revision + 1);
});

test('different burn ages and explosion masks keep distinct fire behavior', () => {
  const batch = new FireMaskBatch();
  const masks = Array.from({ length: 64 }, (_, index) =>
    fragment(10 + (index % 8) * 6, 20 + Math.floor(index / 8) * 6, index % 2 ? 0.2 : 0.8),
  );
  const blast = { ...fragment(0, 0), blastAge: 0.1, blastSeconds: 0.5 };
  const combined = batch.combine([...masks, blast], 100, 100);
  assert.equal(combined.length, 3);
  assert.ok(combined.includes(blast), 'explosions are not merged into steady fragment fire');
  assert.ok(combined.some((mask) => mask.age < 0.25));
  assert.ok(combined.some((mask) => mask.age > 0.75));
});
