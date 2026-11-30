import type { Vec2 } from '../../vehicle/simulation';

type Rect = { x: number; y: number; width: number; height: number };

export type BoundedLiquidField = {
  center: Vec2;
  extentM: number;
  pixelsPerMeter: number;
};

export function liquidFieldRect(field: BoundedLiquidField): Rect {
  const size = field.extentM * field.pixelsPerMeter;
  return {
    x: field.center.x - size / 2,
    y: field.center.y - size / 2,
    width: size,
    height: size,
  };
}

function intersects(a: Rect, b: Rect) {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  );
}

function touchesSource(rect: Rect, point: Vec2, radius: number) {
  return (
    point.x >= rect.x - radius &&
    point.x <= rect.x + rect.width + radius &&
    point.y >= rect.y - radius &&
    point.y <= rect.y + rect.height + radius
  );
}

/** Candidate patches that can connect to a source. Wet cells decide actual connectivity. */
export function connectedLiquidRegion<T extends BoundedLiquidField>(
  fields: readonly T[],
  sources: readonly Vec2[],
  radius = 0,
): T[] {
  if (!fields.length || !sources.length) return [];
  const rects = fields.map(liquidFieldRect);
  const visited = new Uint8Array(fields.length);
  const queue: number[] = [];
  for (let i = 0; i < fields.length; i++)
    if (sources.some((point) => touchesSource(rects[i], point, radius))) {
      visited[i] = 1;
      queue.push(i);
    }
  for (let head = 0; head < queue.length; head++) {
    const rect = rects[queue[head]];
    for (let i = 0; i < fields.length; i++) {
      if (visited[i] || !intersects(rect, rects[i])) continue;
      visited[i] = 1;
      queue.push(i);
    }
  }
  return queue.map((index) => fields[index]);
}
