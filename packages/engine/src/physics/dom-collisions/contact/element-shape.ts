import { elementShapeContains, type ElementShape } from '../../../rendering/scene/element-shape';
import {
  identityDocumentProjection,
  type DocumentProjection,
} from '../../../rendering/scene/page-scene';
import type { Vec2 } from '../../../vehicle/simulation';
import {
  measureStopZone,
  type StopZoneBox,
  type StopZoneGeometryFrame,
} from '../../zones/stop-zones';
import { svgVisibleFill } from '../artwork/svg-visible-fill';
import { recordDriveCount } from '../../../rendering/performance';

type SvgHitMask = { signature: string; width: number; height: number; alpha: Uint8Array | null };
const svgHitMasks = new WeakMap<SVGGeometryElement, SvgHitMask>();
type SvgSeedMask = {
  signature: string;
  footprint: { mask: Uint8Array; coverage: number };
};
const svgSeedMasks = new WeakMap<SVGGeometryElement, SvgSeedMask>();
const svgShapeAttributes = [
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
] as const;

export type ElementBox = {
  shape: ElementShape;
  box: StopZoneBox;
  contains?: (point: Vec2) => boolean;
  rasterize?: (
    resolution: number,
    center: Vec2,
    extentPx: number,
  ) => { mask: Uint8Array; coverage: number } | null;
  visibleSignature?: string;
};

/** CSS applies one common scale when adjacent elliptical radii would overlap. */
export function elementRadii(
  width: number,
  height: number,
  values: readonly string[],
): ElementShape {
  const corners = values.map((value) => {
    const [x = '0', y = x] = value.split(/\s+/);
    const length = (v: string, size: number) =>
      Math.max(0, (parseFloat(v) || 0) * (v.endsWith('%') ? size / 100 : 1));
    return { x: length(x, width), y: length(y, height) };
  }) as unknown as ElementShape['corners'];
  const [a, b, c, d] = corners;
  const scale = Math.min(
    1,
    width / Math.max(1, a.x + b.x),
    width / Math.max(1, d.x + c.x),
    height / Math.max(1, a.y + d.y),
    height / Math.max(1, b.y + c.y),
  );
  return {
    width,
    height,
    corners: corners.map((c) => ({
      x: c.x * scale,
      y: c.y * scale,
    })) as unknown as ElementShape['corners'],
  };
}

export function measureElementBox(
  element: Element,
  offset: Vec2,
  projection: DocumentProjection = identityDocumentProjection,
  frame?: StopZoneGeometryFrame,
): ElementBox | null {
  const rect = projection.viewportRectToDocument(element.getBoundingClientRect(), offset);
  if (!rect.width || !rect.height) return null;
  const css = getComputedStyle(element);
  const html =
    typeof HTMLElement !== 'undefined' && element instanceof HTMLElement ? element : null;
  const width = html?.offsetWidth || rect.width,
    height = html?.offsetHeight || rect.height;
  const measured =
    html && typeof DOMMatrixReadOnly !== 'undefined' ? measureStopZone(html, frame) : null;
  const center = measured
    ? projection.viewportRectToDocument(
        { left: measured.center.x, top: measured.center.y, width: 0, height: 0 },
        offset,
      )
    : null;
  const scale = projection.scale;
  const geometry: ElementBox = {
    shape: elementRadii(width, height, [
      css.borderTopLeftRadius || '0',
      css.borderTopRightRadius || '0',
      css.borderBottomRightRadius || '0',
      css.borderBottomLeftRadius || '0',
    ]),
    box:
      measured && center
        ? {
            center: { x: center.x, y: center.y },
            halfX: { x: measured.halfX.x / scale, y: measured.halfX.y / scale },
            halfY: { x: measured.halfY.x / scale, y: measured.halfY.y / scale },
          }
        : {
            center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
            halfX: { x: rect.width / 2, y: 0 },
            halfY: { x: 0, y: rect.height / 2 },
          },
  };
  if (typeof SVGGeometryElement !== 'undefined' && element instanceof SVGGeometryElement) {
    const visible = svgVisibleFill(element);
    if (!visible) return null;
    const screen = element.getBoundingClientRect();
    const matrix = element.getScreenCTM();
    if (!matrix || typeof element.isPointInFill !== 'function') return null;
    const inverse = matrix.inverse();
    geometry.visibleSignature = visible.signature;
    const hitWidth = Math.max(1, Math.ceil(screen.width * 2));
    const hitHeight = Math.max(1, Math.ceil(screen.height * 2));
    const hitSignature = JSON.stringify([
      visible.signature,
      svgShapeAttributes.map((name) => element.getAttribute(name)),
      getComputedStyle(element).fillRule,
      hitWidth,
      hitHeight,
      matrix.a,
      matrix.b,
      matrix.c,
      matrix.d,
    ]);
    geometry.rasterize = (resolution, center, extentPx) => {
      const seedSignature = JSON.stringify([
        hitSignature,
        resolution,
        extentPx,
        rect.width,
        rect.height,
        Math.round((rect.x - center.x) * 16),
        Math.round((rect.y - center.y) * 16),
      ]);
      const cached = svgSeedMasks.get(element);
      if (cached?.signature === seedSignature) return cached.footprint;
      const scaleX = (resolution * rect.width) / (extentPx * screen.width);
      const scaleY = (resolution * rect.height) / (extentPx * screen.height);
      const fieldX = resolution * (0.5 + (rect.x - center.x) / extentPx);
      const fieldY = resolution * (0.5 + (rect.y - center.y) / extentPx);
      const left = Math.max(0, Math.floor(fieldX));
      const top = Math.max(0, Math.floor(fieldY));
      const right = Math.min(resolution, Math.ceil(fieldX + screen.width * scaleX));
      const bottom = Math.min(resolution, Math.ceil(fieldY + screen.height * scaleY));
      if (right <= left || bottom <= top) return null;
      let cropped: Uint8Array | null;
      try {
        cropped = visible.rasterize(element, {
          width: right - left,
          height: bottom - top,
          transform: [
            scaleX,
            0,
            0,
            scaleY,
            fieldX - screen.left * scaleX - left,
            fieldY - screen.top * scaleY - top,
          ],
        });
      } catch {
        return null;
      }
      if (!cropped) return null;
      const mask = new Uint8Array(resolution * resolution);
      let coverage = 0;
      for (let y = top; y < bottom; y++) {
        const row = cropped.subarray((y - top) * (right - left), (y - top + 1) * (right - left));
        mask.set(row, y * resolution + left);
        for (const alpha of row) coverage += alpha / 255;
      }
      const footprint = { mask, coverage: coverage / mask.length };
      svgSeedMasks.set(element, { signature: seedSignature, footprint });
      recordDriveCount('svg liquid mask builds');
      return footprint;
    };
    let rasterized: SvgHitMask | undefined;
    geometry.contains = (point) => {
      const local = elementLocal(geometry, point);
      const x = screen.left + (local.x / width) * screen.width;
      const y = screen.top + (local.y / height) * screen.height;
      if (!rasterized) {
        rasterized = svgHitMasks.get(element);
        if (rasterized?.signature !== hitSignature) rasterized = undefined;
      }
      if (!rasterized) {
        let alpha: Uint8Array | null = null;
        try {
          alpha = visible.rasterize(element, {
            width: hitWidth,
            height: hitHeight,
            transform: [2, 0, 0, 2, -screen.left * 2, -screen.top * 2],
          });
        } catch {
          // Unsupported SVG paths keep their native point test.
        }
        rasterized = { signature: hitSignature, width: hitWidth, height: hitHeight, alpha };
        svgHitMasks.set(element, rasterized);
        recordDriveCount('svg collision mask builds');
      }
      if (rasterized.alpha) {
        const px = Math.floor((x - screen.left) * 2);
        const py = Math.floor((y - screen.top) * 2);
        return (
          px >= 0 &&
          px < rasterized.width &&
          py >= 0 &&
          py < rasterized.height &&
          rasterized.alpha[py * rasterized.width + px] >= 128
        );
      }
      return (
        element.isPointInFill({
          x: inverse.a * x + inverse.c * y + inverse.e,
          y: inverse.b * x + inverse.d * y + inverse.f,
        }) && visible.contains({ x, y })
      );
    };
  }
  return geometry;
}

export function elementLocal(geometry: ElementBox, point: Vec2): Vec2 {
  const { center, halfX: x, halfY: y } = geometry.box;
  const determinant = x.x * y.y - x.y * y.x;
  if (Math.abs(determinant) < 0.0001) return { x: -Infinity, y: -Infinity };
  const dx = point.x - center.x,
    dy = point.y - center.y;
  return {
    x: (((dx * y.y - dy * y.x) / determinant + 1) * geometry.shape.width) / 2,
    y: (((dy * x.x - dx * x.y) / determinant + 1) * geometry.shape.height) / 2,
  };
}
export const elementContains = (geometry: ElementBox, point: Vec2) =>
  geometry.contains?.(point) ?? elementShapeContains(geometry.shape, elementLocal(geometry, point));
