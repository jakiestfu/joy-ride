import { test } from 'vitest';
test('attractor regressions', async () => {
  const piece = (x, y, detached = true) => ({
    base: { x, y, width: 8, height: 10 },
    ink: { x, y, width: 8, height: 10 },
    offset: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    angle: 0,
    spin: 0,
    detached,
    impactCooldown: 0,
  });
  {
    const [
      { attractPiece, attractorRadiusM },
      { advanceLetterAgainstWalls, letterCollisionRect },
      { readControls },
    ] = await Promise.all([
      import('../packages/engine/src/physics/zones/attractor.ts'),
      import('../packages/engine/src/physics/artwork/letter-motion.ts'),
      import('../packages/engine/src/input/keyboard.ts'),
    ]);
    if (
      attractorRadiusM !== 7 ||
      !readControls(new Set(['Digit6'])).slots.includes(6) ||
      readControls(new Set()).slots.includes(6)
    )
      throw Error('Attractor radius or hold control is missing');
    const field = { center: { x: 0, y: 0 }, velocity: { x: 120, y: 0 }, radiusPx: 100 };
    const loose = piece(35, 0);
    const outside = piece(140, 0);
    const intact = piece(35, 0, false);
    const pushable = piece(35, 0, false);
    const distantPushable = piece(140, 0, false);
    if (
      !attractPiece(loose, field, 1 / 60) ||
      !loose.attractorInfluenced ||
      loose.velocity.x >= 0 ||
      attractPiece(outside, field, 1 / 60) ||
      outside.velocity.x !== 0 ||
      attractPiece(intact, field, 1 / 60) ||
      intact.detached ||
      !attractPiece(pushable, field, 1 / 60, true) ||
      !pushable.detached ||
      !pushable.attractorInfluenced ||
      attractPiece(distantPushable, field, 1 / 60, true) ||
      distantPushable.detached
    )
      throw Error('Attractor did not pull loose pieces and nearby pushable letters');
    const parked = piece(35, -5);
    const parkedField = { ...field, velocity: { x: 0, y: 0 } };
    attractPiece(parked, parkedField, 1 / 60);
    if (parked.velocity.x >= 0 || parked.velocity.y !== 0)
      throw Error('Attractor added a scripted tangential orbit instead of radial force');
    const arcing = piece(35, -5);
    arcing.velocity.y = 110;
    attractPiece(arcing, parkedField, 1 / 60);
    if (arcing.velocity.x >= 0 || arcing.velocity.y <= 0)
      throw Error("Attractor did not preserve the piece's existing tangential momentum");
    const fleeing = piece(85, -5);
    fleeing.velocity.x = 600;
    attractPiece(fleeing, parkedField, 1 / 60);
    advanceLetterAgainstWalls(fleeing, 1 / 60, []);
    advanceLetterAgainstWalls(fleeing, 1 / 60, []);
    const fleeingVelocity = fleeing.velocity.x;
    if (
      attractPiece(fleeing, parkedField, 1 / 60) ||
      fleeing.attractorInfluenced ||
      fleeing.velocity.x !== fleeingVelocity
    )
      throw Error('A piece that flew out of range remained captured');
    const fastField = { center: { x: 0, y: 0 }, velocity: { x: 650, y: 0 }, radiusPx: 100 };
    const leftBehind = piece(35, -5);
    for (let frame = 0; frame < 18; frame++) {
      fastField.center.x += fastField.velocity.x / 60;
      attractPiece(leftBehind, fastField, 1 / 60);
      advanceLetterAgainstWalls(leftBehind, 1 / 60, []);
    }
    if (attractPiece(leftBehind, fastField, 1 / 60) || leftBehind.attractorInfluenced)
      throw Error('A fast moving car could not outrun its attracted piece');
    const beforeRelease = loose.velocity.x;
    attractPiece(loose, null, 1 / 60);
    if (loose.attractorInfluenced || loose.velocity.x !== beforeRelease)
      throw Error('Releasing the attractor did not let debris coast');
    const blocked = piece(55, 0);
    const wall = { x: 80, y: -50, width: 5, height: 100 };
    const blockedField = { center: { x: 120, y: 0 }, velocity: { x: 0, y: 0 }, radiusPx: 100 };
    for (let frame = 0; frame < 90; frame++) {
      attractPiece(blocked, blockedField, 1 / 60);
      advanceLetterAgainstWalls(blocked, 1 / 60, [wall]);
    }
    const blockedRect = letterCollisionRect(blocked);
    if (!blocked.attractorInfluenced || blockedRect.x + blockedRect.width > wall.x + 0.2)
      throw Error('Attracted debris crossed a solid wall');
    console.log(
      'Attractor force, pushable letters, momentum, escape, release, walls, and input passed.',
    );
  }
});
