import type { PlaygroundObject, PlaygroundRegistry } from '../../authoring/bindings/registry';
import type { ObjectSpec } from '../../authoring/config/schema';

export type SelectionKind =
  'solid' | 'pushable' | 'artwork' | 'crushable' | 'combustible' | 'liquid';

/** Caches enabled object capabilities from one playground registry snapshot. */
export class DomObjectSelection {
  playground?: PlaygroundRegistry;
  private unsubscribe?: () => void;
  private collection?: readonly PlaygroundObject[];
  private specs = new WeakMap<Element, ObjectSpec>();
  private selections = new Map<SelectionKind, Element[]>();
  private dirty = true;

  constructor(private readonly onChange: () => void) {}

  setPlayground(registry: PlaygroundRegistry) {
    this.unsubscribe?.();
    this.playground = registry;
    this.collection = undefined;
    this.invalidate();
    this.unsubscribe = registry.subscribe(() => {
      this.invalidate();
      this.onChange();
    });
  }

  invalidate() {
    this.dirty = true;
  }

  specFor(element?: Element): ObjectSpec | undefined {
    if (!element) return;
    this.refresh();
    return this.specs.get(element);
  }

  selected(kind: SelectionKind): Element[] {
    this.refresh();
    return this.selections.get(kind) ?? [];
  }

  dispose() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.playground = undefined;
    this.collection = undefined;
    this.specs = new WeakMap();
    this.selections.clear();
    this.dirty = true;
  }

  private refresh() {
    if (!this.dirty) return;
    this.dirty = false;
    const objects = this.playground?.objects;
    if (this.collection === objects) return;
    this.collection = objects;
    this.specs = new WeakMap();
    this.selections.clear();
    for (const kind of [
      'solid',
      'pushable',
      'artwork',
      'crushable',
      'combustible',
      'liquid',
    ] as const)
      this.selections.set(kind, []);
    for (const { target, spec } of objects ?? []) {
      this.specs.set(target, spec as ObjectSpec);
      if (spec.enabled === false) continue;
      if (spec.breakable || (spec.burnable && !spec.combustible))
        this.selections.get('artwork')!.push(target);
      if (spec.solid === true && !spec.breakable && !spec.combustible)
        this.selections.get('solid')!.push(target);
      for (const kind of ['pushable', 'crushable', 'combustible', 'liquid'] as const)
        if (spec[kind]) this.selections.get(kind)!.push(target);
    }
  }
}
