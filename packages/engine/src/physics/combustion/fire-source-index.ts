import type { Rect } from '../artwork/artwork-types';
import type { FireSource } from './fire-transfer';

/** Spatial contact index shared by ink, solid surfaces and fuel receivers. */
export class FireSourceIndex {
  private readonly cells = new Map<string, FireSource[]>();
  private readonly largeSources: FireSource[] = [];
  private readonly cellSize = 64;

  constructor(private readonly sources: readonly FireSource[]) {
    for (const source of sources) {
      const bounds = source.bounds ?? {
        x: source.point.x,
        y: source.point.y,
        width: 0,
        height: 0,
      };
      const left = Math.floor((bounds.x - source.radiusPx) / this.cellSize);
      const right = Math.floor((bounds.x + bounds.width + source.radiusPx) / this.cellSize);
      const top = Math.floor((bounds.y - source.radiusPx) / this.cellSize);
      const bottom = Math.floor((bounds.y + bounds.height + source.radiusPx) / this.cellSize);
      if ((right - left + 1) * (bottom - top + 1) > 256) {
        this.largeSources.push(source);
        continue;
      }
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const key = `${x}:${y}`;
          const bucket = this.cells.get(key) ?? [];
          bucket.push(source);
          this.cells.set(key, bucket);
        }
    }
  }

  *near(rect: Rect): Generator<FireSource> {
    const left = Math.floor(rect.x / this.cellSize);
    const right = Math.floor((rect.x + rect.width) / this.cellSize);
    const top = Math.floor(rect.y / this.cellSize);
    const bottom = Math.floor((rect.y + rect.height) / this.cellSize);
    if ((right - left + 1) * (bottom - top + 1) > 256) {
      for (const source of this.sources) if (this.overlaps(source, rect)) yield source;
      return;
    }
    const seen = new Set<FireSource>();
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++)
        for (const source of this.cells.get(`${x}:${y}`) ?? [])
          if (!seen.has(source)) {
            seen.add(source);
            yield source;
          }
    for (const source of this.largeSources) if (this.overlaps(source, rect)) yield source;
  }

  private overlaps(source: FireSource, rect: Rect) {
    const bounds = source.bounds ?? {
      x: source.point.x,
      y: source.point.y,
      width: 0,
      height: 0,
    };
    const radius = source.radiusPx;
    return (
      bounds.x - radius <= rect.x + rect.width &&
      bounds.x + bounds.width + radius >= rect.x &&
      bounds.y - radius <= rect.y + rect.height &&
      bounds.y + bounds.height + radius >= rect.y
    );
  }
}
