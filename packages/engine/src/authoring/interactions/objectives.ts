import type {
  ObjectiveSpec,
  ObjectiveHandle,
  ObjectiveProgress,
  ObjectiveEventDetail,
} from '../config/contracts';
import type { PlaygroundObject, PlaygroundRegistry } from '../bindings/registry';
import type { PlaygroundZones } from './zones';
import { validateObjectiveSpec } from '../config/objective-validation';
import { cloneState } from '../../state/clone-state';
import { readOnly } from '../../state/read-only';

type Goal = Extract<ObjectiveSpec, { type: string }>;
type Row = { current: number; complete: boolean; seen: Set<string> };
type Entry = {
  id: string;
  spec: Goal;
  rows: Map<string, Row>;
  target?: Element;
  definition?: boolean;
};
type Saved = { id: string; signature: string; rows: Map<string, Row> }[];

/** Counts committed gameplay events. No score, damage, pickup consumption, or simulation is owned here. */
export class PlaygroundObjectives {
  private entries = new Map<string, Entry>();
  private declarations = new Map<Element, { id: string; signature: string }>();
  private dirty = true;
  private disposed = false;
  private unsubscribe: () => void;
  private unsubscribeZones: () => void;

  constructor(
    readonly registry: PlaygroundRegistry,
    private readonly zones: PlaygroundZones,
  ) {
    this.unsubscribe = registry.subscribe(() => {
      this.dirty = true;
    });
    this.unsubscribeZones = zones.onEvent((name, detail) => {
      if (name !== 'trigger:qualify') return;
      const object = detail.object as PlaygroundObject;
      const trigger = object.spec.trigger;
      if ((typeof trigger === 'object' ? trigger.preset : trigger) === 'pickup')
        this.record('collect', object, (detail.vehicle as { id: string }).id);
    });
    try {
      for (const [id, spec] of Object.entries(registry.definitions.objectives ?? {}))
        if ('type' in spec) this.add(id, spec as Goal, undefined, true);
      this.sync();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  objective(id: string, input: ObjectiveSpec): ObjectiveHandle {
    if (this.disposed) throw new Error('Playground is disposed');
    const spec = validateObjectiveSpec(input);
    if ('steps' in spec) return this.zones.objective(id, spec);
    return this.add(id, spec);
  }

  private add(id: string, spec: Goal, target?: Element, definition = false): ObjectiveHandle {
    this.zones.reserveObjective(id);
    const entry: Entry = { id, spec: structuredClone(spec), rows: new Map(), target, definition };
    this.entries.set(id, entry);
    this.clear(entry);
    return {
      id,
      get state() {
        return PlaygroundObjectives.state(entry);
      },
      reset: () => {
        if (this.entries.get(id) === entry) this.clear(entry);
      },
      dispose: () => {
        if (this.entries.get(id) === entry) this.remove(id);
      },
    };
  }
  private static state(entry: Entry): readonly ObjectiveProgress[] {
    return Object.freeze(
      [...entry.rows].map(([vehicleId, row]) =>
        Object.freeze({
          vehicleId,
          current: row.current,
          target: entry.spec.type === 'score' ? entry.spec.points : entry.spec.count,
          complete: row.complete,
        }),
      ),
    );
  }
  private clear(entry: Entry) {
    entry.rows.clear();
    if ((entry.spec.progress ?? 'scene') === 'scene')
      entry.rows.set('scene', { current: 0, complete: false, seen: new Set() });
  }
  private remove(id: string) {
    this.entries.delete(id);
    this.zones.releaseObjective(id);
  }

  /** Registry changes, not score/HUD output, drive declaration discovery. */
  sync() {
    if (!this.dirty || this.disposed) return;
    this.dirty = false;
    const roots = [...this.registry.root.querySelectorAll('[data-jr-objective]')];
    if (this.registry.root instanceof Element && this.registry.root.matches('[data-jr-objective]'))
      roots.unshift(this.registry.root);
    const native = roots.filter((root) => root.hasAttribute('data-jr-objective-type'));
    for (const [root, previous] of this.declarations)
      if (!native.includes(root)) {
        this.remove(previous.id);
        this.declarations.delete(root);
      }
    this.zones.syncObjectives();
    for (const root of native) {
      try {
        const id = root.getAttribute('data-jr-objective') ?? '';
        const type = root.getAttribute('data-jr-objective-type');
        const spec = validateObjectiveSpec({
          type,
          ...(type === 'score'
            ? { points: Number(root.getAttribute('data-jr-objective-points')) }
            : { count: Number(root.getAttribute('data-jr-objective-count')) }),
          ...(root.hasAttribute('data-jr-objective-targets')
            ? {
                targets: root
                  .getAttribute('data-jr-objective-targets')!
                  .split(/[\s,]+/)
                  .filter(Boolean),
              }
            : {}),
          ...(root.hasAttribute('data-jr-objective-progress')
            ? { progress: root.getAttribute('data-jr-objective-progress') }
            : {}),
          ...(root.hasAttribute('data-jr-objective-event')
            ? { event: root.getAttribute('data-jr-objective-event') }
            : {}),
        }) as Goal;
        const signature = JSON.stringify({ id, spec });
        const previous = this.declarations.get(root);
        if (previous?.signature === signature) continue;
        // Validate/reserve the replacement before releasing a working declaration with another ID.
        if (previous?.id !== id && this.zones.hasObjective(id))
          throw new Error(`Objective already exists: ${id}`);
        if (previous) this.remove(previous.id);
        this.add(id, spec, root);
        this.declarations.set(root, { id, signature });
      } catch (error) {
        this.registry.report(error, root);
      }
    }
  }

  record(
    type: 'collect' | 'crush' | 'break' | 'ignite',
    object: PlaygroundObject,
    vehicleId?: string,
  ) {
    if (this.disposed || object.spec.enabled === false) return;
    for (const entry of [...this.entries.values()]) {
      if (this.entries.get(entry.id) !== entry) continue;
      const spec = entry.spec;
      if (spec.type !== type || (spec.targets && !spec.targets.includes(object.id))) continue;
      const scope = (spec.progress ?? 'scene') === 'scene' ? 'scene' : vehicleId;
      if (!scope) continue;
      const row = entry.rows.get(scope) ?? { current: 0, complete: false, seen: new Set<string>() };
      if (row.complete || row.seen.has(object.id)) continue;
      row.seen.add(object.id);
      row.current = Math.min(spec.count, row.current + 1);
      entry.rows.set(scope, row);
      this.publish(entry, scope, row, spec.count);
    }
  }

  updateScore(points: number) {
    if (this.disposed || !Number.isFinite(points)) return;
    for (const entry of [...this.entries.values()]) {
      if (this.entries.get(entry.id) !== entry || entry.spec.type !== 'score') continue;
      const row = entry.rows.get('scene')!;
      const next = Math.max(0, Math.min(entry.spec.points, points));
      if (row.complete || next === row.current) continue;
      row.current = next;
      this.publish(entry, 'scene', row, entry.spec.points);
    }
  }

  private publish(entry: Entry, scope: string, row: Row, target: number) {
    row.complete = row.current >= target;
    const detail: ObjectiveEventDetail = readOnly({
      objective: {
        id: entry.id,
        type: entry.spec.type,
        current: row.current,
        target,
        complete: row.complete,
      },
      ...(scope === 'scene' ? {} : { vehicle: { id: scope } }),
    });
    const emit = (name: string) =>
      (entry.target ?? this.registry.root).dispatchEvent(
        new CustomEvent(`joyride:${name}`, { bubbles: true, detail }),
      );
    emit('objective:progress');
    if (row.complete) {
      emit('objective:complete');
      if (entry.spec.event) emit(entry.spec.event);
    }
  }

  exportObjectives(): Readonly<Record<string, ObjectiveSpec>> {
    if (this.disposed) throw new Error('Playground is disposed');
    return {
      ...this.zones.exportObjectives(),
      ...Object.fromEntries(
        [...this.entries]
          .filter(([, entry]) => !entry.target && !entry.definition)
          .map(([id, entry]) => [id, structuredClone(entry.spec)]),
      ),
    };
  }
  captureState(): Saved {
    return cloneState(
      [...this.entries].map(([id, entry]) => ({
        id,
        signature: JSON.stringify(entry.spec),
        rows: entry.rows,
      })),
    );
  }
  restoreState(saved: Saved) {
    for (const entry of this.entries.values()) this.clear(entry);
    for (const value of cloneState(saved)) {
      const entry = this.entries.get(value.id);
      if (entry && JSON.stringify(entry.spec) === value.signature) entry.rows = value.rows;
    }
  }
  reset() {
    for (const entry of this.entries.values()) this.clear(entry);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    this.unsubscribeZones();
    for (const id of this.entries.keys()) this.zones.releaseObjective(id);
    this.entries.clear();
    this.declarations.clear();
  }
}
