import type { GameEvent } from '@joy-ride/engine/engine';
import type { PlaygroundObject, PlaygroundRegistry } from '@joy-ride/engine/playground';
import type { Vec2 } from '@joy-ride/engine/simulation';

export type ObjectEventName = 'hit' | 'ignite' | 'break' | 'burnout' | 'explode' | 'crush';
export type ObjectEventDetail = Readonly<{
  object: PlaygroundObject;
  vehicle?: Readonly<{ id: string }>;
  point?: Readonly<Vec2>;
  points?: number;
}>;

function objectEventName(event: GameEvent): ObjectEventName | null {
  switch (event.kind) {
    case 'object':
      return event.type;
    case 'destructibleDestroyed':
      return event.cause ?? 'break';
    case 'combustionExplosion':
      return 'explode';
    case 'crush':
      return 'crush';
    case 'impact':
      return 'hit';
    case 'scrape':
      return null;
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

export function objectEventFromGame(registry: PlaygroundRegistry, event: GameEvent) {
  const name = objectEventName(event);
  if (!name) return null;
  const object = event.element
    ? registry.get(event.element)
    : registry.objects.find((candidate) => candidate.id === event.objectId);
  if (!object) return null;
  const point =
    event.kind === 'impact' ? event.impact.point : 'point' in event ? event.point : undefined;
  const detail: ObjectEventDetail = Object.freeze({
    object,
    vehicle: event.vehicleId ? Object.freeze({ id: event.vehicleId }) : undefined,
    point: point && Object.freeze({ ...point }),
    ...('points' in event ? { points: event.points } : {}),
  });
  return { name, target: object.target, detail };
}
