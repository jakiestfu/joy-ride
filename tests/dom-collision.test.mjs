import { test } from 'vitest';
test('dom collision regressions', async () => {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  {
    const [
      { carRectangleOverlap },
      { maskContactPoint, maskDocumentBounds, maskOverlapsRect, maskSeparation, maskSupportPoint },
      { letterCollisionRect, hitLetter, advanceLetter, advanceLetterAgainstWalls },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/vehicle/vehicle-mask.ts'),
      import('../packages/engine/src/physics/artwork/letter-motion.ts'),
    ]);
    const car = {
      center: { x: 100, y: 100 },
      forward: { x: 1, y: 0 },
      side: { x: 0, y: 1 },
      halfLength: 45,
      halfWidth: 20,
    };
    const wall = { x: 135, y: 75, width: 30, height: 50 };
    const move = carRectangleOverlap(car, wall);
    check(
      move && move.x < 0 && Math.abs(move.y) < 0.01,
      'side contact did not move the car out of the wall',
    );
    check(
      move &&
        !carRectangleOverlap(
          { ...car, center: { x: car.center.x + move.x - 0.01, y: car.center.y + move.y } },
          wall,
        ),
      'wall correction left the car overlapping',
    );
    check(
      !carRectangleOverlap(car, { x: 200, y: 200, width: 50, height: 50 }),
      'a distant wall collided',
    );
    const rotated = {
      ...car,
      forward: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
      side: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
    };
    check(Boolean(carRectangleOverlap(rotated, wall)), 'rotated car missed a nearby wall');
    check(
      !carRectangleOverlap(rotated, { x: 250, y: 100, width: 3, height: 50 }),
      'rotated car collided with a distant narrow wall',
    );
    const mask = {
      columns: 5,
      rows: 5,
      solid: Uint8Array.from([
        0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0,
      ]),
    };
    const silhouette = {
      center: { x: 0, y: 0 },
      forward: { x: 1, y: 0 },
      side: { x: 0, y: 1 },
      halfLength: 50,
      halfWidth: 20,
    };
    const emptyCorner = { x: 40, y: -4, width: 8, height: 8 };
    check(
      Boolean(carRectangleOverlap(silhouette, emptyCorner)) &&
        !maskOverlapsRect(mask, silhouette, emptyCorner),
      'transparent image edge still acted like a collision box',
    );
    const paintedBounds = maskDocumentBounds(mask, silhouette);
    check(
      paintedBounds.x > -50 && paintedBounds.x + paintedBounds.width < 50,
      'viewport boundary still used the transparent image rectangle',
    );
    const sparkContact = maskSupportPoint(mask, silhouette, { x: 1, y: 0 });
    check(
      sparkContact.x >= 19.9 && sparkContact.x < 40 && Math.abs(sparkContact.y) < 15,
      'impact effect was not anchored to a painted vehicle pixel',
    );
    const cornerContact = maskContactPoint(mask, silhouette, { x: 18, y: 7, width: 8, height: 6 });
    check(
      cornerContact.x >= 19.9 && cornerContact.y > 0,
      'small wall contact used an unrelated corner of the vehicle',
    );
    const contact = { x: 18, y: -4, width: 8, height: 8 };
    check(maskOverlapsRect(mask, silhouette, contact), 'painted mask pixel missed a letter');
    const distance = maskSeparation(mask, silhouette, contact, { x: -1, y: 0 }, 40);
    check(
      distance > 0 &&
        distance < 40 &&
        !maskOverlapsRect(mask, { ...silhouette, center: { x: -distance, y: 0 } }, contact),
      'mask separation left a gap or overlap at the wall',
    );
    const glyph = {
      base: { ...contact },
      ink: { ...contact },
      offset: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      spin: 0,
      detached: false,
      impactCooldown: 0,
    };
    hitLetter(glyph, { x: 100, y: 0 }, { x: 1, y: 0 }, 2);
    check(
      glyph.detached && glyph.impactCooldown > 0,
      'first letter hit did not detach or rate-limit the character',
    );
    advanceLetter(glyph, 0.2);
    const moved = letterCollisionRect(glyph);
    check(
      moved.x > contact.x + 2 && glyph.impactCooldown === 0,
      'letter collision box did not follow the displaced character',
    );
    const movedCar = {
      ...silhouette,
      center: { x: moved.x + moved.width / 2 - 22, y: moved.y + moved.height / 2 },
    };
    check(
      maskOverlapsRect(mask, movedCar, moved),
      'vehicle mask missed the detached character at its new position',
    );
    const before = { ...glyph.velocity };
    hitLetter(glyph, { x: 100, y: 0 }, { x: 1, y: 0 }, -2);
    check(
      glyph.impactCooldown > 0 && (glyph.velocity.x !== before.x || glyph.velocity.y !== before.y),
      'second letter hit did not change its motion',
    );
    const letterAt = (x, y, velocity, angle = 0) => ({
      base: { x, y, width: 8, height: 10 },
      ink: { x, y, width: 8, height: 10 },
      offset: { x: 0, y: 0 },
      velocity,
      angle,
      spin: 0,
      detached: true,
      impactCooldown: 0,
    });
    const thinWall = { x: 30, y: 0, width: 2, height: 100 };
    const fastLetter = letterAt(10, 20, { x: 3000, y: 0 });
    advanceLetterAgainstWalls(fastLetter, 0.1, [thinWall]);
    check(
      letterCollisionRect(fastLetter).x + letterCollisionRect(fastLetter).width <=
        thinWall.x + 0.01 && fastLetter.velocity.x < 0,
      'fast letter tunneled through a thin wall',
    );
    const touchingLetter = letterAt(22, 20, { x: 3000, y: 0 });
    advanceLetterAgainstWalls(touchingLetter, 0.1, [thinWall]);
    check(
      letterCollisionRect(touchingLetter).x + letterCollisionRect(touchingLetter).width <=
        thinWall.x + 0.01 && touchingLetter.velocity.x < 0,
      'letter touching a wall crossed it in one frame',
    );
    const slidingLetter = letterAt(10, 20, { x: 500, y: 200 });
    advanceLetterAgainstWalls(slidingLetter, 0.08, [thinWall]);
    check(
      letterCollisionRect(slidingLetter).x + letterCollisionRect(slidingLetter).width <=
        thinWall.x + 0.01 &&
        slidingLetter.offset.y > 0 &&
        slidingLetter.velocity.y > 0,
      'letter did not stop and slide along a wall',
    );
    const rotatedLetter = letterAt(18, 20, { x: 200, y: 0 }, 0.4);
    advanceLetterAgainstWalls(rotatedLetter, 0.08, [thinWall]);
    check(
      letterCollisionRect(rotatedLetter).x + letterCollisionRect(rotatedLetter).width <=
        thinWall.x + 0.01,
      'rotated letter overlapped the wall',
    );
    for (let i = 0; i < 30; i++) advanceLetterAgainstWalls(rotatedLetter, 1 / 120, [thinWall]);
    check(
      letterCollisionRect(rotatedLetter).x + letterCollisionRect(rotatedLetter).width <=
        thinWall.x + 0.01,
      'letter passed through the wall after repeated simulation steps',
    );
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else console.log('DOM wall and breakable-letter collision checks passed.');
});
