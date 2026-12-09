import type { Renderer } from '../../../rendering/renderer';
import type { VehicleEntity } from '../../../vehicle/vehicle-entity';
import type { Vec2 } from '../../../vehicle/simulation';
import type { Rect } from '../../artwork/artwork-types';
import type { TirePaintSource } from '../../../rendering/marks/tire-paint';
import type { LiquidElementSeed } from '../../../rendering/fluid/liquid-footprint';
import { recordDriveCount } from '../../../rendering/performance';
import { liquidConfig } from '../../liquid/liquid-config';
import { DomLiquidBacking } from './liquid-backing';
import { elementContains, type ElementBox } from '../contact/element-shape';
import type { ElementLiquidSource } from './liquid';

export type DomLiquidZone = {
  element: Element;
  rect: Rect;
  source: TirePaintSource | null;
  liquidSource: ElementLiquidSource | null;
  geometry: ElementBox | null;
};

export type DomLiquidStepState = {
  liquidElements: readonly DomLiquidZone[];
  liquidBackings: Map<Element, DomLiquidBacking>;
};

const seedCache = new WeakMap<
  DomLiquidZone,
  {
    geometry: ElementBox;
    measuredGeometry: ElementBox;
    source: TirePaintSource | null;
    liquidSource: ElementLiquidSource | null;
    dpr: number;
    bounds: Rect;
    shapeAttributes: string;
    seed: LiquidElementSeed;
  }
>();

// Camera transforms round viewport rectangles to float precision. Those differences
// must not reset live pigment/deformation by rasterizing an unchanged source again.
// Firefox lays out transformed coordinates in 1/60 px units. Stay below a
// visible pixel while allowing that quantization when undoing the camera offset.
const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1 / 32;
const samePoint = (a: Vec2, b: Vec2) => sameNumber(a.x, b.x) && sameNumber(a.y, b.y);
const sameBounds = (a: Rect, b: Rect) =>
  samePoint(a, b) && sameNumber(a.width, b.width) && sameNumber(a.height, b.height);
function sameGeometry(a: ElementBox, b: ElementBox) {
  if (a === b) return true;
  return (
    a.visibleSignature === b.visibleSignature &&
    sameNumber(a.shape.width, b.shape.width) &&
    sameNumber(a.shape.height, b.shape.height) &&
    a.shape.corners.every((corner, index) => samePoint(corner, b.shape.corners[index])) &&
    samePoint(a.box.center, b.box.center) &&
    samePoint(a.box.halfX, b.box.halfX) &&
    samePoint(a.box.halfY, b.box.halfY)
  );
}

function seedFor(zone: DomLiquidZone): LiquidElementSeed | null {
  const source = zone.liquidSource;
  const geometry = zone.geometry;
  if ((!source && !zone.source) || !geometry) return null;
  const cached = seedCache.get(zone);
  const bounds = zone.rect;
  const dpr = window.devicePixelRatio;
  const shapeAttributes =
    cached?.measuredGeometry === geometry
      ? cached.shapeAttributes
      : typeof SVGGeometryElement !== 'undefined' && zone.element instanceof SVGGeometryElement
        ? JSON.stringify(
            ['d', 'points', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry'].map((name) =>
              zone.element.getAttribute(name),
            ),
          )
        : '';
  let contentBounds = cached?.measuredGeometry === geometry ? cached.seed.contentBounds! : bounds;
  const svg =
    typeof SVGGeometryElement !== 'undefined' && zone.element instanceof SVGGeometryElement
      ? zone.element.ownerSVGElement
      : null;
  if (svg && cached?.measuredGeometry !== geometry) {
    // The backing promotes the whole SVG. Use the fill's projection to preserve
    // document coordinates during scrolling and virtual-camera zoom.
    const rect = svg.getBoundingClientRect();
    const fill = zone.element.getBoundingClientRect();
    if (fill.width > 0 && fill.height > 0) {
      const scaleX = bounds.width / fill.width;
      const scaleY = bounds.height / fill.height;
      const left = bounds.x + (rect.left - fill.left) * scaleX;
      const top = bounds.y + (rect.top - fill.top) * scaleY;
      const x = Math.min(bounds.x, left);
      const y = Math.min(bounds.y, top);
      contentBounds = {
        x,
        y,
        width: Math.max(bounds.x + bounds.width, left + rect.width * scaleX) - x,
        height: Math.max(bounds.y + bounds.height, top + rect.height * scaleY) - y,
      };
    }
  }
  if (
    cached &&
    sameGeometry(cached.geometry, geometry) &&
    cached.source === zone.source &&
    cached.liquidSource === source &&
    cached.dpr === dpr &&
    cached.shapeAttributes === shapeAttributes &&
    sameBounds(cached.bounds, bounds) &&
    sameBounds(cached.seed.contentBounds!, contentBounds)
  ) {
    cached.measuredGeometry = geometry;
    return cached.seed;
  }
  const paintColor = zone.source?.color
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number);
  const kind = source?.kind ?? 'paint';
  const color =
    source?.color ??
    (paintColor?.length === 3
      ? (paintColor as [number, number, number])
      : liquidConfig.paint.color);
  const profile = {
    opacity: source ? liquidConfig[kind].alpha * source.opacity : (zone.source?.opacity ?? 1),
    deformation: source?.deformation ?? liquidConfig.paint.deformation,
    distanceM: source?.distanceM ?? zone.source?.distanceM ?? 30,
  };
  const seed: LiquidElementSeed = {
    key: zone.element,
    kind,
    color,
    profile,
    bounds,
    contentBounds,
    signature: JSON.stringify([
      kind,
      geometry.shape,
      geometry.box,
      geometry.visibleSignature,
      color,
      profile,
      dpr,
      shapeAttributes,
    ]),
    contains: (point) => elementContains(geometry, point),
    rasterize: geometry.rasterize,
  };
  seedCache.set(zone, {
    geometry,
    measuredGeometry: geometry,
    source: zone.source,
    liquidSource: source,
    dpr,
    bounds,
    shapeAttributes,
    seed,
  });
  recordDriveCount('liquid seed descriptors');
  return seed;
}

/** Fallback for a newly discovered element before its liquid field is seeded. */
export function tirePaintAt(
  state: DomLiquidStepState,
  points: readonly Vec2[],
): (TirePaintSource | null)[] {
  return points.map((point) => {
    for (let index = state.liquidElements.length - 1; index >= 0; index--) {
      const { element, source, geometry } = state.liquidElements[index];
      if (
        source &&
        geometry &&
        !state.liquidBackings.has(element) &&
        elementContains(geometry, point)
      )
        return source;
    }
    return null;
  });
}

/** HTML contributes initial coverage to the same field used by emitted liquid. */
export function stepElementLiquids(
  state: DomLiquidStepState,
  renderer: Renderer,
  _vehicles: readonly VehicleEntity[],
  _seconds: number,
) {
  const seeds: LiquidElementSeed[] = [];
  for (const zone of state.liquidElements) {
    const seed = seedFor(zone);
    if (seed) seeds.push(seed);
  }
  const active = renderer.syncElementLiquids(seeds);
  for (const [element, backing] of state.liquidBackings)
    if (!active.has(element)) {
      backing.dispose();
      state.liquidBackings.delete(element);
    }
  for (const seed of seeds) {
    const field = active.get(seed.key);
    if (!field) continue;
    const element = seed.key as HTMLElement | SVGGeometryElement;
    let backing = state.liquidBackings.get(element);
    if (!backing) {
      backing = new DomLiquidBacking(element);
      state.liquidBackings.set(element, backing);
    }
  }
}
