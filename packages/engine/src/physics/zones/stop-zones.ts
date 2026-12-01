import type { Vec2 } from '../../vehicle/simulation';

export type StopZoneState = {
  inside: boolean;
  departed: boolean;
  stoppedSeconds: number;
  stopped: boolean;
};
export type StopZoneOptions = {
  requireExit?: boolean;
  dwellSeconds?: number;
  maxSpeedMps?: number;
  suspended?: boolean;
};
export const emptyStopZoneState = (): StopZoneState => ({
  inside: false,
  departed: false,
  stoppedSeconds: 0,
  stopped: false,
});

/** A deliberate stop fires once per visit. Time spent paused never counts. */
export function stepStopZone(
  previous: StopZoneState,
  inside: boolean,
  outsideMargin: boolean,
  speedMps: number,
  seconds: number,
  options: StopZoneOptions = {},
): StopZoneState {
  const departed = previous.departed || outsideMargin;
  const armed = !options.requireExit || departed;
  const stoppedSeconds =
    inside && armed && !options.suspended && Math.abs(speedMps) < (options.maxSpeedMps ?? 0.25)
      ? previous.stoppedSeconds + Math.max(0, Math.min(0.2, seconds))
      : 0;
  return {
    inside,
    departed,
    stoppedSeconds,
    stopped:
      inside &&
      (previous.stopped || stoppedSeconds >= Math.max(0.05, options.dwellSeconds ?? 0.45)),
  };
}

/** Half-edge vectors retain CSS rotation, scale and skew, including transformed ancestors. */
export type StopZoneBox = { center: Vec2; halfX: Vec2; halfY: Vec2 };
export function stopZoneContains(box: StopZoneBox, point: Vec2, margin = 0) {
  const { halfX: x, halfY: y } = box;
  const determinant = x.x * y.y - x.y * y.x;
  if (Math.abs(determinant) < 0.0001) return false;
  const dx = point.x - box.center.x,
    dy = point.y - box.center.y;
  const u = (dx * y.y - dy * y.x) / determinant;
  const v = (dy * x.x - dx * x.y) / determinant;
  return (
    Math.abs(u) <= 1 + margin / Math.max(1, Math.hypot(x.x, x.y)) &&
    Math.abs(v) <= 1 + margin / Math.max(1, Math.hypot(y.x, y.y))
  );
}

/** Shared only inside one presentation frame; direct geometry calls remain fresh. */
export class StopZoneGeometryFrame {
  private readonly transforms = new WeakMap<HTMLElement, DOMMatrixReadOnly | null>();
  transform(element: HTMLElement): DOMMatrixReadOnly | null {
    if (!this.transforms.has(element)) this.transforms.set(element, localTransform(element));
    return this.transforms.get(element)!;
  }
}
function localTransform(element: HTMLElement): DOMMatrixReadOnly | null {
  const style = getComputedStyle(element);
  if (style.visibility === 'hidden' || style.display === 'none') return null;
  let local = new DOMMatrixReadOnly();
  // Individual transform properties precede the transform list in CSS.
  if (style.rotate && style.rotate !== 'none') {
    const rotation = style.rotate.trim().split(/\s+/);
    if (rotation.length > 1 && rotation.slice(0, -1).join(' ') !== 'z') return null;
    const angle = rotation.at(-1)!;
    const value = parseFloat(angle);
    const degrees = angle.endsWith('grad')
      ? value * 0.9
      : angle.endsWith('rad')
        ? (value * 180) / Math.PI
        : angle.endsWith('turn')
          ? value * 360
          : value;
    local = local.rotate(degrees);
  }
  if (style.scale && style.scale !== 'none') {
    const [x, y] = style.scale.split(/\s+/).map(Number);
    local = local.scale(x, y ?? x);
  }
  if (style.transform && style.transform !== 'none')
    local = local.multiply(new DOMMatrixReadOnly(style.transform));
  if (!local.is2D) return null;
  return local;
}

export function measureStopZone(
  element: HTMLElement,
  frame?: StopZoneGeometryFrame,
): StopZoneBox | null {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  let matrix = new DOMMatrixReadOnly();
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const local = frame ? frame.transform(node) : localTransform(node);
    if (!local) return null;
    matrix = local.multiply(matrix);
  }
  return {
    center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    halfX: { x: (matrix.a * element.offsetWidth) / 2, y: (matrix.b * element.offsetWidth) / 2 },
    halfY: { x: (matrix.c * element.offsetHeight) / 2, y: (matrix.d * element.offsetHeight) / 2 },
  };
}
