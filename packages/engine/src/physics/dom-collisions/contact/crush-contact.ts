import { createCrushPaintBurst, type CrushPaintBurst } from '../../paint/crush-paint';
import { measureStopZone } from '../../zones/stop-zones';
import { maskBoxCoverage, maskOverlapsRect, type VehicleMask } from '../../vehicle/vehicle-mask';
import { carRectangleOverlap, type VehicleShape } from '../artwork/vehicle-artwork-contact';
import { times, v, type Vec2 } from '../../../vehicle/simulation';
import type { Rect } from '../../artwork/artwork-types';
import type { ObjectSpec } from '../../../authoring/config/schema';

export type CrushedState = {
  classes?: string[];
  scale: string;
  opacity: string;
  transform: string;
  transition: string;
  transformOrigin: string;
  applied?: Partial<
    Record<'scale' | 'opacity' | 'transform' | 'transition' | 'transformOrigin', string>
  >;
};

type CrushTarget = { element: Element; rect: Rect; points: number };
type CrushOptions = Exclude<ObjectSpec['crushable'], boolean | undefined>;
type CrushContact = {
  targets: readonly CrushTarget[];
  crushed: Map<HTMLElement, CrushedState>;
  spills: Map<HTMLElement, CrushPaintBurst>;
  shape: VehicleShape;
  mask: VehicleMask;
  scale: number;
  projectionScale: number;
  velocity: Vec2;
  options: (element: HTMLElement) => CrushOptions | undefined;
  claimPoints: (element: HTMLElement, points: number) => number;
  emitSpill: (burst: CrushPaintBurst) => void;
  onCrush?: (element: HTMLElement, points: number, point: Vec2) => void;
};

/** Resolve crushable DOM targets after solid wall contact has moved the vehicle. */
export function crushVehicleTargets(contact: CrushContact) {
  const { shape, mask, scale, projectionScale } = contact;
  for (const zone of contact.targets) {
    const element = zone.element;
    const overlap = carRectangleOverlap(shape, zone.rect);
    if (
      !(element instanceof HTMLElement) ||
      contact.crushed.has(element) ||
      !overlap ||
      !maskOverlapsRect(mask.alpha, shape, zone.rect)
    )
      continue;
    const footprint = typeof DOMMatrixReadOnly !== 'undefined' ? measureStopZone(element) : null;
    const coverage = maskBoxCoverage(mask.alpha, shape, {
      center: v(zone.rect.x + zone.rect.width / 2, zone.rect.y + zone.rect.height / 2),
      halfX: footprint ? times(footprint.halfX, 1 / projectionScale) : v(zone.rect.width / 2, 0),
      halfY: footprint ? times(footprint.halfY, 1 / projectionScale) : v(0, zone.rect.height / 2),
    });
    // Grazing a bumper or a transparent sprite corner must not crush an object.
    if (coverage < 0.5) continue;
    const saved: CrushedState = {
      scale: element.style.scale,
      opacity: element.style.opacity,
      transform: element.style.transform,
      transition: element.style.transition,
      transformOrigin: element.style.transformOrigin,
    };
    contact.crushed.set(element, saved);
    const config = contact.options(element);
    const classes = (config?.crushedClass?.trim().split(/\s+/) ?? []).filter(
      (token) => !element.classList.contains(token),
    );
    saved.classes = classes;
    if (classes.length) element.classList.add(...classes);
    element.dataset.jrCrushed = '';
    element.style.transition = 'none';
    // Custom classes own their artwork and layout. Plain crushables retain the original squash.
    if (!config?.crushedClass || config.scale !== undefined) {
      element.style.transformOrigin = 'center center';
      const turn = config?.crushedClass ? 0 : (Math.random() - 0.5) * 14;
      const skew = config?.crushedClass ? 0 : (Math.random() - 0.5) * 8;
      const shrink = config?.scale ?? 0.82 + Math.random() * 0.08;
      element.style.transform = [
        element.style.transform,
        `rotate(${turn.toFixed(1)}deg) skew(${skew.toFixed(1)}deg) scale(${shrink.toFixed(2)})`,
      ]
        .filter(Boolean)
        .join(' ');
    }
    if (!config?.crushedClass || config.opacity !== undefined)
      element.style.opacity = String(config?.opacity ?? 0.45);
    if (config?.crushedPaintColor) {
      // A rotated bounding box is larger than the object: measure actual transformed area.
      const width = footprint
        ? (2 * Math.hypot(footprint.halfX.x, footprint.halfX.y)) / projectionScale
        : zone.rect.width;
      const area = footprint
        ? (4 *
            Math.abs(
              footprint.halfX.x * footprint.halfY.y - footprint.halfX.y * footprint.halfY.x,
            )) /
          (projectionScale * projectionScale)
        : zone.rect.width * zone.rect.height;
      const height = area / Math.max(width, 0.001);
      const bounds = {
        x: zone.rect.x + (zone.rect.width - width) / 2,
        y: zone.rect.y + (zone.rect.height - height) / 2,
        width,
        height,
      };
      const burst = createCrushPaintBurst(
        bounds,
        scale,
        config.crushedPaintColor,
        v(contact.velocity.x, -contact.velocity.y),
      );
      contact.spills.set(element, burst);
      contact.emitSpill(burst);
    }
    saved.applied = {
      transformOrigin: element.style.transformOrigin,
      transition: element.style.transition,
      transform: element.style.transform,
      opacity: element.style.opacity,
    };
    contact.onCrush?.(
      element,
      contact.claimPoints(element, zone.points),
      v(zone.rect.x + zone.rect.width / 2, zone.rect.y + zone.rect.height / 2),
    );
  }
}
