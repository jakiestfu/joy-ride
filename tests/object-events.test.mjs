import { test } from 'vitest';
import assert from 'node:assert/strict';

test('game object events become the public DOM event names and details', async () => {
  const { objectEventFromGame } = await import('../packages/browser/src/page/object-events.ts');
  const target = new EventTarget();
  const object = { id: 'crate', target };
  const registry = {
    get: (element) => (element === target ? object : null),
    objects: [object],
  };
  const point = { x: 12, y: 34 };
  const cases = [
    [{ kind: 'object', type: 'ignite', point, element: target }, 'ignite'],
    [{ kind: 'impact', impact: { point }, objectId: 'crate' }, 'hit'],
    [{ kind: 'destructibleDestroyed', point, points: 7, objectId: 'crate' }, 'break'],
    [
      { kind: 'destructibleDestroyed', point, points: 7, cause: 'burnout', element: target },
      'burnout',
    ],
    [{ kind: 'combustionExplosion', point, points: 9, element: target }, 'explode'],
    [{ kind: 'crush', point, points: 3, element: target }, 'crush'],
  ];
  for (const [event, name] of cases) {
    const converted = objectEventFromGame(registry, { ...event, vehicleId: 'player' });
    assert.equal(converted?.name, name);
    assert.equal(converted?.target, target);
    assert.equal(converted?.detail.object, object);
    assert.deepEqual(converted?.detail.point, point);
    assert.deepEqual(converted?.detail.vehicle, { id: 'player' });
    assert.equal(converted?.detail.points, 'points' in event ? event.points : undefined);
    assert(Object.isFrozen(converted?.detail));
  }
  assert.equal(
    objectEventFromGame(registry, { kind: 'scrape', impact: { point }, element: target }),
    null,
    'scrapes do not expose an object event',
  );
  assert.equal(
    objectEventFromGame(registry, { kind: 'crush', point, points: 1, objectId: 'unknown' }),
    null,
    'events without an authored object are not dispatched',
  );
});
