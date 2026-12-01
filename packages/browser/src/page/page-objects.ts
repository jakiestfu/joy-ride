import type { PlaygroundRegistry, PlaygroundObject } from '@joy-ride/engine/playground';
import type { Renderer } from '@joy-ride/engine/rendering';

export type SceneObjectPreview = { image?: string; color?: string; text?: string };
export type SceneObject = {
  readonly id: string;
  readonly name: string;
  readonly element: string;
  readonly capabilities: readonly string[];
  readonly preview: Readonly<SceneObjectPreview>;
  readonly state: string;
  readonly resettable: boolean;
};
export type SceneObjectInspector = {
  getSnapshot(): readonly SceneObject[];
  subscribe(listener: () => void): () => void;
  getTarget(id: string): Element | null;
  reveal(id: string): boolean;
  reset(id: string): boolean;
  remove(id: string): boolean;
};

function describe({ id, target, spec }: PlaygroundObject): SceneObject {
  const text = ((target as HTMLElement).innerText ?? target.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const images = target.matches('img')
    ? [target as HTMLImageElement]
    : [...target.querySelectorAll<HTMLImageElement>('img')];
  const image = images.find((item) => getComputedStyle(item).display !== 'none') ?? images[0];
  const name =
    (typeof spec.meta?.name === 'string' ? spec.meta.name : '') ||
    target.getAttribute('aria-label') ||
    target.getAttribute('title') ||
    image?.alt ||
    text ||
    target.id ||
    target.tagName.toLowerCase();
  const capabilities: string[] = [];
  for (const [key, label] of [
    ['crushable', 'Crushable'],
    ['breakable', 'Breakable'],
    ['burnable', 'Burnable'],
    ['combustible', 'Combustible'],
    ['pushable', 'Pushable'],
    ['solid', 'Wall'],
    ['liquid', 'Liquid'],
    ['debris', 'Debris'],
    ['hud', 'Readout'],
  ] as const)
    if (spec[key]) capabilities.push(label);
  if (spec.trigger) {
    const preset =
      typeof spec.trigger === 'string'
        ? spec.trigger
        : typeof spec.trigger === 'object'
          ? spec.trigger.preset
          : undefined;
    capabilities.push(preset ? preset.charAt(0).toUpperCase() + preset.slice(1) : 'Trigger');
  }
  const style = getComputedStyle(target);
  const backgroundImage = style.backgroundImage?.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
  const color =
    spec.liquid && typeof spec.liquid.color === 'string' && spec.liquid.color !== 'auto'
      ? spec.liquid.color
      : style.backgroundColor;
  let svgImage: string | undefined;
  const svg = target.tagName.toLowerCase() === 'svg' ? target : target.querySelector('svg');
  if (!image && svg) {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.style.opacity = '1';
    clone.style.color = getComputedStyle(svg).color;
    svgImage = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
  }
  const preview: SceneObjectPreview = {
    image: image?.currentSrc || image?.src || svgImage || backgroundImage,
    color: color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)' ? color : undefined,
    text: text.slice(0, 20),
  };
  const state =
    target.getAttribute('data-jr-crushed') !== null
      ? 'Crushed'
      : target.getAttribute('data-jr-trigger-state') ||
        (style.visibility === 'hidden' ? 'Hidden' : 'Active');
  return Object.freeze({
    id,
    name: name.slice(0, 90),
    element: `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : target.getAttribute('data-jr-id') ? `[${target.getAttribute('data-jr-id')}]` : ''}`,
    capabilities: Object.freeze(capabilities),
    preview: Object.freeze(preview),
    state,
    resettable: capabilities.some((kind) => !['Wall', 'Texture', 'Readout'].includes(kind)),
  });
}

/** Read-only snapshots and narrowly scoped commands for the live page's object registry. */
export class PageObjects implements SceneObjectInspector {
  private snapshot: readonly SceneObject[] = Object.freeze([]);
  private notificationQueued = false;
  private dirty = true;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: () => void;
  constructor(
    private readonly registry: PlaygroundRegistry,
    private readonly renderer: Renderer,
    private readonly commands: { reset(id: string): boolean; remove(id: string): boolean },
  ) {
    this.unsubscribe = registry.subscribe(this.refresh);
  }
  refresh = () => {
    if (this.disposed) return;
    this.dirty = true;
    if (this.notificationQueued || !this.listeners.size) return;
    this.notificationQueued = true;
    queueMicrotask(() => {
      this.notificationQueued = false;
      if (!this.disposed) for (const listener of this.listeners) listener();
    });
  };
  getSnapshot = (): readonly SceneObject[] => {
    if (!this.dirty || this.disposed) return this.snapshot;
    const objects = this.registry.objects
      .filter(
        (object) =>
          object.spec.enabled !== false &&
          [
            'crushable',
            'breakable',
            'burnable',
            'combustible',
            'pushable',
            'solid',
            'liquid',
            'debris',
            'trigger',
          ].some((kind) => object.spec[kind as keyof typeof object.spec]),
      )
      .map(describe);
    this.dirty = false;
    const same =
      objects.length === this.snapshot.length &&
      objects.every((object, index) => {
        const previous = this.snapshot[index];
        return (
          object.id === previous.id &&
          object.name === previous.name &&
          object.element === previous.element &&
          object.state === previous.state &&
          object.capabilities.join(',') === previous.capabilities.join(',') &&
          object.preview.image === previous.preview.image &&
          object.preview.color === previous.preview.color &&
          object.preview.text === previous.preview.text
        );
      });
    if (!same) this.snapshot = Object.freeze(objects);
    return this.snapshot;
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    this.dirty = true;
    return () => {
      this.listeners.delete(listener);
    };
  };
  getTarget = (id: string): Element | null => {
    if (this.disposed) return null;
    const object = this.registry.objects.find(
      (item) => item.id === id && item.spec.enabled !== false,
    );
    return object?.target.isConnected ? object.target : null;
  };
  reveal = (id: string) => {
    const target = this.getTarget(id);
    if (!target) return false;
    this.renderer.interruptFollow();
    target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    this.renderer.flashTargets((ctx, scroll) => {
      const rect = target.getBoundingClientRect();
      const corners = [
        [rect.left, rect.top],
        [rect.left + rect.width, rect.top],
        [rect.left + rect.width, rect.top + rect.height],
        [rect.left, rect.top + rect.height],
      ].map(([x, y]) => this.renderer.documentFromViewport({ x, y }));
      ctx.save();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      corners.forEach((point, index) =>
        index
          ? ctx.lineTo(point.x - scroll.x, point.y - scroll.y)
          : ctx.moveTo(point.x - scroll.x, point.y - scroll.y),
      );
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    return true;
  };
  reset = (id: string) => {
    if (this.disposed) return false;
    const done = this.commands.reset(id);
    this.refresh();
    return done;
  };
  remove = (id: string) => {
    if (this.disposed) return false;
    const done = this.commands.remove(id);
    this.refresh();
    return done;
  };
  dispose() {
    this.disposed = true;
    this.unsubscribe();
    this.listeners.clear();
    this.snapshot = Object.freeze([]);
  }
}
