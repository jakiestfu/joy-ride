import { cssColorAppearance } from '../../rendering/scene/css-color';
import { svgVisibleFill } from '../dom-collisions/artwork/svg-visible-fill';

export const autoPaintClass = 'joy-ride-auto-paint';
const minimumSvgEdge = 32;
const minimumSvgArea = 1600;
const excluded =
  '[data-jr-embed],[data-jr-ui],[data-jr-overlay],[data-jr-liquid],[data-jr-text-run],[data-jr-auto-paint="false"]';
const ignoredTags = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TEMPLATE',
  'NOSCRIPT',
  'CANVAS',
  'IFRAME',
  'IMG',
  'VIDEO',
]);

function withoutOwnedLayerStyle(value: string, layerOwned: boolean) {
  const style = document.createElement('span').style;
  style.cssText = value;
  if (layerOwned) {
    style.removeProperty('z-index');
    if (
      style.getPropertyValue('position') === 'relative' &&
      style.getPropertyPriority('position') === 'important'
    )
      style.removeProperty('position');
  }
  return style.cssText;
}

/** Chroma and lightness reject neutral UI and barely tinted whites/blacks, including modern CSS colors. */
export function autoPaintColor(value: string): boolean {
  const pigment = cssColorAppearance(value);
  if (!pigment || pigment.alpha < 0.65) return false;
  // OKLCH avoids hue-dependent RGB channel thresholds. Bright yellow remains paint,
  // while neutral UI, pale tints and nearly black colors stay ordinary page content.
  return pigment.chroma >= 0.05 && pigment.lightness >= 0.2 && pigment.lightness <= 0.98;
}

/** Relative and absolute caps prevent page wrappers and large hero/section backgrounds becoming paint. */
export function autoPaintSize(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
) {
  return (
    width >= 8 &&
    height >= 8 &&
    width <= Math.min(960, viewportWidth * 0.95) &&
    height <= Math.min(420, viewportHeight * 0.65) &&
    width * height <= Math.min(160_000, viewportWidth * viewportHeight * 0.22)
  );
}

/** Incremental viewport discovery, separate from the physics/render loop. Classes are owned and reversible. */
export class AutoPaint {
  private owned = new Set<Element>();
  private verified = new WeakMap<Element, { revision: number; width: number; height: number }>();
  private roots = new Set<Element>();
  private task: { root: Element; node: Element | null } | null = null;
  private timer: number | null = null;
  private disposed = false;
  geometryRevision = 0;
  private observer: MutationObserver;
  private resize: ResizeObserver;
  constructor(
    private onChange: () => void,
    private wetColor: (element: Element) => string | undefined = () => undefined,
    readonly root: Document | Element = document,
  ) {
    this.observer = new MutationObserver((records) => {
      this.releaseOutsideScope();
      for (const record of records) {
        const element =
          record.target instanceof Element ? record.target : record.target.parentElement;
        if (!element) continue;
        if (element.closest('defs')) {
          const svg = (element as SVGElement).ownerSVGElement;
          if (svg) {
            if (this.affectsOwned(svg)) this.geometryRevision++;
            this.enqueue(svg);
          }
          continue;
        }
        const blocked = element.closest(excluded);
        if (blocked) {
          for (const owned of this.owned) if (blocked.contains(owned)) this.enqueue(owned);
          continue;
        }
        if (record.type === 'attributes' && record.attributeName === 'class') {
          const withoutMarker = (value: string) =>
            value
              .split(/\s+/)
              .filter((name) => name && name !== autoPaintClass)
              .sort()
              .join(' ');
          if (
            withoutMarker(record.oldValue ?? '') ===
              withoutMarker(element.getAttribute('class') ?? '') &&
            (!this.owned.has(element) || element.classList.contains(autoPaintClass))
          )
            continue;
        }
        // The wet-paint renderer temporarily swaps authored styles during its own measurements.
        if (
          record.attributeName === 'style' &&
          this.wetColor(element) &&
          (element instanceof HTMLElement
            ? element.style.backgroundColor === 'transparent'
            : element instanceof SVGElement && element.style.fill === 'transparent')
        )
          continue;
        if (
          record.attributeName === 'style' &&
          (record.oldValue?.includes('--joy-ride-z-index') ||
            element.getAttribute('style')?.includes('--joy-ride-z-index')) &&
          withoutOwnedLayerStyle(record.oldValue ?? '', true) ===
            withoutOwnedLayerStyle(element.getAttribute('style') ?? '', true)
        )
          continue;
        if (
          record.type === 'childList' &&
          [...record.addedNodes, ...record.removedNodes].every(
            (node) =>
              node instanceof Element && (node.matches(excluded) || ignoredTags.has(node.tagName)),
          )
        )
          continue;
        if (this.affectsOwned(element)) this.geometryRevision++;
        this.enqueue(element);
      }
    });
    this.resize = new ResizeObserver((entries) => {
      for (const entry of entries) this.enqueue(entry.target);
    });
    this.observer.observe(this.root instanceof Element ? this.root : this.root.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: [
        'class',
        'style',
        'hidden',
        'data-jr-auto-paint',
        'data-jr-liquid',
        'fill',
        'd',
        'points',
        'x',
        'y',
        'width',
        'height',
        'cx',
        'cy',
        'r',
        'rx',
        'ry',
        'clip-path',
        'mask',
        'transform',
      ],
    });
    window.addEventListener('resize', this.refresh, { passive: true });
    this.root.addEventListener('load', this.refresh, true);
    this.refresh();
  }
  private get scopeElement(): Element | null {
    return this.root instanceof Element ? this.root : (this.root.body ?? this.root.documentElement);
  }
  private contains(element: Element) {
    const root = this.scopeElement;
    return !!root && (element === root || root.contains(element));
  }
  get elements(): readonly Element[] {
    return [...this.owned].filter((element) => element.isConnected && this.contains(element));
  }
  has(element: Element) {
    return this.owned.has(element);
  }
  private affectsOwned(element: Element) {
    for (const owned of this.owned) if (element.contains(owned)) return true;
    return false;
  }
  private releaseOutsideScope() {
    let changed = false;
    for (const element of this.owned)
      if (!element.isConnected || !this.contains(element)) {
        this.owned.delete(element);
        element.classList.remove(autoPaintClass);
        this.resize.unobserve(element);
        changed = true;
      }
    if (changed) this.onChange();
  }
  refresh = () => {
    const root = this.scopeElement;
    if (this.disposed || !root) return;
    this.geometryRevision++;
    this.releaseOutsideScope();
    this.roots.clear();
    this.task = null;
    // Revisit former matches even when their containing branch has scrolled out of view.
    for (const element of this.owned) this.roots.add(element);
    this.roots.add(root);
    this.schedule();
  };
  private enqueue(element: Element) {
    const root = this.scopeElement;
    if (this.disposed || !root || !this.contains(element) || this.roots.has(root)) return;
    if (element === root || this.roots.size > 64) {
      this.refresh();
      return;
    }
    this.roots.add(element);
    this.schedule();
  }
  private schedule() {
    if (this.timer === null) this.timer = window.setTimeout(this.scan, 32);
  }
  private scan = () => {
    this.timer = null;
    if (this.disposed) return;
    const started = performance.now();
    const changes = new Map<Element, boolean>();
    let count = 0;
    while (count++ < 80 && performance.now() - started < 3) {
      if (!this.task?.node) {
        const root = this.roots.values().next().value as Element | undefined;
        if (!root) break;
        this.roots.delete(root);
        this.task = { root, node: root };
      }
      const node = this.task.node!;
      let descend = false;
      if (
        node.isConnected &&
        this.contains(node) &&
        !ignoredTags.has(node.tagName) &&
        !node.closest(excluded) &&
        !node.closest('defs')
      ) {
        const html = node instanceof HTMLElement;
        const svgShape =
          typeof SVGGeometryElement !== 'undefined' && node instanceof SVGGeometryElement;
        const rect = node.getBoundingClientRect();
        descend = true;
        let eligible = false;
        if (
          (html || svgShape) &&
          node !== document.body &&
          node.tagName !== 'MAIN' &&
          autoPaintSize(rect.width, rect.height, innerWidth, innerHeight) &&
          (!svgShape ||
            (rect.width >= minimumSvgEdge &&
              rect.height >= minimumSvgEdge &&
              rect.width * rect.height >= minimumSvgArea))
        ) {
          const verified = this.verified.get(node);
          if (
            this.owned.has(node) &&
            verified?.revision === this.geometryRevision &&
            verified.width === rect.width &&
            verified.height === rect.height
          )
            eligible = true;
          else {
            const css = getComputedStyle(node);
            const authored = svgShape ? css.fill : css.backgroundColor;
            const color =
              authored === 'rgba(0, 0, 0, 0)' || authored === 'transparent'
                ? (this.wetColor(node) ?? authored)
                : authored;
            eligible =
              css.display !== 'none' &&
              css.visibility === 'visible' &&
              Number(css.opacity) >= 0.65 &&
              (svgShape || css.backgroundImage === 'none') &&
              autoPaintColor(color) &&
              (!svgShape || svgVisibleFill(node as SVGGeometryElement) !== null);
          }
          if (eligible)
            this.verified.set(node, {
              revision: this.geometryRevision,
              width: rect.width,
              height: rect.height,
            });
        }
        if (this.owned.has(node) || eligible) changes.set(node, eligible);
      } else if (this.owned.has(node)) changes.set(node, false);
      if (descend && node.firstElementChild) this.task.node = node.firstElementChild;
      else {
        let next: Element | null = node;
        while (next && next !== this.task.root && !next.nextElementSibling)
          next = next.parentElement;
        this.task.node = next && next !== this.task.root ? next.nextElementSibling : null;
      }
    }
    // All geometry/style reads precede writes, avoiding layout thrashing within a batch.
    let changed = false;
    for (const [element, eligible] of changes) {
      if (
        eligible &&
        !element.classList.contains(autoPaintClass) &&
        (this.owned.has(element) || this.owned.size < 256)
      ) {
        element.classList.add(autoPaintClass);
        this.owned.add(element);
        this.resize.observe(element);
        changed = true;
      } else if (!eligible && this.owned.delete(element)) {
        this.verified.delete(element);
        element.classList.remove(autoPaintClass);
        this.resize.unobserve(element);
        changed = true;
      }
    }
    if (changed) this.onChange();
    if (this.task?.node || this.roots.size) this.schedule();
  };
  dispose() {
    this.disposed = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.observer.disconnect();
    this.resize.disconnect();
    window.removeEventListener('resize', this.refresh);
    this.root.removeEventListener('load', this.refresh, true);
    for (const element of this.owned) element.classList.remove(autoPaintClass);
    this.owned.clear();
    this.roots.clear();
    this.task = null;
    this.onChange();
  }
}
