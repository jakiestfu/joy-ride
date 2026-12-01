import { backgroundIsDark } from '../marks/skid-style';
import { resolveCssColor } from './css-color';

type ToneLayer = { color: readonly number[]; alpha: number };
type ToneGroup = { opacity: number; layers: (ToneLayer | ToneGroup)[] };
function compositeTone(group: ToneGroup): readonly [number, number, number, number] {
  let red = 0,
    green = 0,
    blue = 0,
    alpha = 0;
  for (const layer of group.layers) {
    const color =
      'layers' in layer
        ? compositeTone(layer)
        : [
            layer.color[0] * layer.alpha,
            layer.color[1] * layer.alpha,
            layer.color[2] * layer.alpha,
            layer.alpha,
          ];
    red += (1 - alpha) * color[0];
    green += (1 - alpha) * color[1];
    blue += (1 - alpha) * color[2];
    alpha += (1 - alpha) * color[3];
    if (alpha >= 0.9999) break;
  }
  return [red * group.opacity, green * group.opacity, blue * group.opacity, alpha * group.opacity];
}

/** Composite visible backgrounds and CSS opacity groups before choosing local vehicle appearance. */
export function surfaceToneAtViewportPoint(
  point: { x: number; y: number },
  fallback = false,
): boolean | null {
  const root: ToneGroup = { opacity: 1, layers: [] };
  const styles = new Map<Element, CSSStyleDeclaration>();
  const containers = new Map<Element, ToneGroup>();
  const styleFor = (element: Element) => {
    let style = styles.get(element);
    if (!style) {
      style = getComputedStyle(element);
      styles.set(element, style);
    }
    return style;
  };
  const containerFor = (element: Element): ToneGroup => {
    const cached = containers.get(element);
    if (cached) return cached;
    const parent = element.parentElement ? containerFor(element.parentElement) : root;
    const value = Number.parseFloat(styleFor(element).opacity);
    const opacity = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    let container = parent;
    // Opacity creates a stacking context: composite its children/background first, then fade the group.
    if (opacity < 1) {
      container = { opacity, layers: [] };
      parent.layers.push(container);
    }
    containers.set(element, container);
    return container;
  };
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    if (
      !(element instanceof HTMLElement) ||
      element.closest('[data-jr-overlay],[data-jr-embed],[data-jr-touch-controls]')
    )
      continue;
    const resolved = resolveCssColor(styleFor(element).backgroundColor);
    if (!resolved || resolved.alpha <= 0) continue;
    const channels = resolved.color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number);
    containerFor(element).layers.push({ color: channels, alpha: resolved.alpha });
  }
  const [red, green, blue, alpha] = compositeTone(root);
  if (alpha <= 0) return null;
  const base = fallback ? 0 : 255;
  return backgroundIsDark(
    `rgb(${red + base * (1 - alpha)} ${green + base * (1 - alpha)} ${blue + base * (1 - alpha)})`,
  );
}

/** Per-vehicle samples bound DOM hit testing while keeping surface changes responsive. */
export class PageSurfaceTones {
  private samples = new WeakMap<
    object,
    { x: number; y: number; at: number; dark: boolean; fallback: boolean }
  >();
  constructor(private readonly resolve = surfaceToneAtViewportPoint) {}
  at(subject: object, point: { x: number; y: number }, fallback: boolean, now = performance.now()) {
    const sample = this.samples.get(subject);
    if (
      sample &&
      sample.fallback === fallback &&
      now - sample.at < 80 &&
      Math.hypot(point.x - sample.x, point.y - sample.y) < 48
    )
      return sample.dark;
    const dark = this.resolve(point, fallback) ?? fallback;
    this.samples.set(subject, { x: point.x, y: point.y, at: now, dark, fallback });
    return dark;
  }
}
