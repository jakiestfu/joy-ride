import type { Vec2 } from '../../vehicle/simulation';
import { identityDocumentProjection, type DocumentProjection, type PageRect } from './page-scene';

export type CameraRegion = {
  element: Element;
  bounds: PageRect;
  fixed: boolean;
  zoom?: number;
};

export function cameraRegionScale(
  bounds: PageRect,
  viewport: { width: number; height: number },
  zoom?: number,
) {
  const fit = Math.min(
    Math.max(1, viewport.width - 32) / Math.max(1, bounds.width + 160),
    Math.max(1, viewport.height - 32) / Math.max(1, bounds.height + 160),
  );
  return Math.max(0.1, Math.min(3, zoom ?? fit));
}

export function selectCameraRegion(regions: readonly CameraRegion[], point: Vec2) {
  let selected: CameraRegion | null = null;
  for (const region of regions) {
    const b = region.bounds;
    if (point.x < b.x || point.y < b.y || point.x >= b.x + b.width || point.y >= b.y + b.height)
      continue;
    if (
      !selected ||
      selected.element.contains(region.element) ||
      (!region.element.contains(selected.element) &&
        b.width * b.height < selected.bounds.width * selected.bounds.height)
    )
      selected = region;
  }
  return selected;
}

/** Poll layout at a bounded rate; scrolling/zooming cannot change a region's document bounds. */
export class CameraRegions {
  private regions: CameraRegion[] = [];
  private measuredAt = -Infinity;

  constructor(private readonly projection: DocumentProjection = identityDocumentProjection) {}

  at(point: Vec2, offset: Vec2, time: number) {
    if (time - this.measuredAt > 120) {
      this.measuredAt = time;
      this.regions = Array.from(document.querySelectorAll('[data-jr-camera],[data-jr-camera-zoom]'))
        .filter((element) => !element.closest('[data-jr-ui],[data-jr-overlay]'))
        .flatMap((element) => {
          const mode = element.getAttribute('data-jr-camera');
          if (mode !== null && mode !== 'fixed' && mode !== 'follow') return [];
          const bounds = this.projection.viewportRectToDocument(
            element.getBoundingClientRect(),
            offset,
          );
          if (bounds.width <= 0 || bounds.height <= 0) return [];
          const value = element.getAttribute('data-jr-camera-zoom');
          const zoom = value?.trim() ? Number(value) : NaN;
          if (mode === null && (!Number.isFinite(zoom) || zoom <= 0)) return [];
          return [
            {
              element,
              bounds,
              fixed: mode === 'fixed',
              zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : undefined,
            },
          ];
        });
    }
    return selectCameraRegion(
      this.regions.filter((region) => region.element.isConnected),
      point,
    );
  }

  reset() {
    this.regions = [];
    this.measuredAt = -Infinity;
  }
}
