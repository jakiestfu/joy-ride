import type { CollisionImpact } from './scene-geometry';
import type { Vec2 } from '../vehicle/simulation';
import { cloneState } from '../state/clone-state';

export type GameEvent = (
  | { kind: 'impact'; impact: CollisionImpact }
  | { kind: 'scrape'; impact: CollisionImpact }
  | { kind: 'crush'; point: Vec2; points: number }
  | { kind: 'combustionExplosion'; point: Vec2; points: number }
  | { kind: 'destructibleDestroyed'; point: Vec2; points: number; cause?: 'break' | 'burnout' }
  | { kind: 'object'; type: 'hit' | 'ignite'; point: Vec2 }
) & { element?: Element; objectId?: string; vehicleId?: string };

/** Copy simulation values without cloning host-owned canvas/DOM identity. */
export function snapshotGameEvent(event: GameEvent): GameEvent {
  if (event.kind === 'impact' || event.kind === 'scrape') {
    const { element: impactElement, ...impact } = event.impact;
    const { element, ...values } = event;
    return {
      ...cloneState({ ...values, impact }),
      element,
      impact: { ...cloneState(impact), element: impactElement },
    };
  }
  const { element, ...values } = event;
  return { ...cloneState(values), element };
}

/** Events are produced by systems and consumed once, in the same simulation step. */
export class GameEvents {
  private pending: GameEvent[] = [];
  private readonly listeners = new Set<(event: GameEvent) => void>();
  private draining = false;

  constructor(
    private readonly onObserverError: (error: unknown) => void = (error) =>
      console.error('Joy Ride event observer failed.', error),
  ) {}

  subscribe(listener: (event: GameEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  captureState() {
    return this.pending.map(snapshotGameEvent);
  }
  restoreState(state: readonly GameEvent[]) {
    this.pending = state.map(snapshotGameEvent);
  }

  emit(event: GameEvent) {
    this.pending.push(event);
  }

  drain(consume: (event: GameEvent) => void) {
    if (this.draining || !this.pending.length) return;
    const batch = this.pending;
    this.pending = [];
    this.draining = true;
    try {
      for (const event of batch) {
        // Consumers update simulation state. Their failure is fatal to this step;
        // the detached batch can never replay already-applied score or damage.
        consume(event);
        for (const listener of [...this.listeners]) {
          if (!this.listeners.has(listener)) continue;
          try {
            listener(event);
          } catch (error) {
            try {
              this.onObserverError(error);
            } catch (reportError) {
              console.error('Joy Ride event observer error reporting failed.', reportError);
            }
          }
        }
      }
    } finally {
      this.draining = false;
    }
  }

  clear() {
    this.pending.length = 0;
  }
}
