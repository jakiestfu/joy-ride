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
    source: TirePaintSource | null;
    liquidSource: ElementLiquidSource | null;
    dpr: number;
    bounds: Rect;
    seed: LiquidElementSeed;
  }
>();

function seedFor(zone: DomLiquidZone): LiquidElementSeed | null {
  const source = zone.liquidSource;
  const geometry = zone.geometry;
  if ((!source && !zone.source) || !geometry) return null;
  const cached = seedCache.get(zone);
  const bounds = zone.rect;
  const dpr = window.devicePixelRatio;
  if (
    cached?.geometry === geometry &&
    cached.source === zone.source &&
    cached.liquidSource === source &&
    cached.dpr === dpr &&
    cached.bounds.x === bounds.x &&
    cached.bounds.y === bounds.y &&
    cached.bounds.width === bounds.width &&
    cached.bounds.height === bounds.height
  )
    return cached.seed;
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
  let contentBounds = bounds;
  const svg =
    typeof SVGGeometryElement !== 'undefined' && zone.element instanceof SVGGeometryElement
      ? zone.element.ownerSVGElement
      : null;
  if (svg) {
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
      typeof SVGGeometryElement !== 'undefined' && zone.element instanceof SVGGeometryElement
        ? ['d', 'points', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry'].map((name) =>
            zone.element.getAttribute(name),
          )
        : null,
    ]),
    contains: (point) => elementContains(geometry, point),
    rasterize: geometry.rasterize,
  };
  seedCache.set(zone, { geometry, source: zone.source, liquidSource: source, dpr, bounds, seed });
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
