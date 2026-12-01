import type { PlaygroundRegistry } from './registry';
import type { HudSpec } from '../config/schema';

/** Canonical physical units; display conversion belongs to the output formatter. */
export type PlaygroundHudSnapshot = {
  fps: number;
  speedMps: number;
  rpm?: number;
  gear?: string | number;
  health: number;
  points: number;
};
type OwnedValue = { original: Node[]; node: Text; last: string };
const owns = (target: Element, value: OwnedValue) =>
  target.childNodes.length === 1 &&
  target.firstChild === value.node &&
  value.node.data === value.last;

/** DOM readouts use the registry's discovery and the host's presentation clock. */
export class PlaygroundHud {
  private readonly values = new Map<Element, OwnedValue>();
  private disposed = false;

  constructor(private readonly registry: Pick<PlaygroundRegistry, 'objects'>) {}

  update(snapshot: PlaygroundHudSnapshot) {
    if (this.disposed) return;
    const active = new Set<Element>();
    for (const object of this.registry.objects) {
      const hud = object.spec.hud;
      if (!hud || object.spec.enabled === false) continue;
      const target = object.target;
      active.add(target);
      const text = formatHudValue(hud, snapshot);
      let value = this.values.get(target);
      if (!value || !owns(target, value)) {
        const original = [...target.childNodes];
        const node = target.ownerDocument.createTextNode(text);
        target.replaceChildren(node);
        value = { original, node, last: text };
        this.values.set(target, value);
      } else if (value.last !== text) {
        value.node.data = text;
        value.last = text;
      }
    }
    for (const target of this.values.keys()) if (!active.has(target)) this.restore(target);
  }

  private restore(target: Element) {
    const value = this.values.get(target);
    if (!value) return;
    if (owns(target, value)) target.replaceChildren(...value.original);
    this.values.delete(target);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const target of this.values.keys()) this.restore(target);
  }
}

export function formatHudValue(hud: HudSpec, snapshot: PlaygroundHudSnapshot): string {
  let value = hud.field === 'speed' ? snapshot.speedMps : snapshot[hud.field];
  if (hud.field === 'gear') return value == null ? '—' : String(value);
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (hud.field === 'speed') {
    value *= hud.unit === 'kmh' ? 3.6 : hud.unit === 'mps' ? 1 : 1 / 0.44704;
  }
  return value.toFixed(hud.precision ?? 0);
}
