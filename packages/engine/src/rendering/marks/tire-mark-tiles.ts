import { drawLiquidTread } from '../fluid/liquid-tread';
import type { TirePaintMark } from './tire-paint';
import { cloneState } from '../../state/clone-state';
import { recordDriveCount } from '../performance';

const tileSize = 256;
const maxTiles = 48;

type Tile = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

/** Rasterize settled document-space paint once, then only composite visible tiles. */
export class TireMarkTiles {
  constructor(private readonly overPuddle: boolean | null = null) {}
  private tiles = new Map<string, Tile>();
  private records = new Map<string, TirePaintMark[]>();
  private archived = 0;
  private references = 0;
  private processed = 0;
  private ratio = 0;
  private scale = 0;

  captureState() {
    return {
      marks: cloneState([...new Set([...this.records.values()].flat())]),
      processed: this.processed,
      scale: this.scale,
    };
  }

  restoreState(state: ReturnType<TireMarkTiles['captureState']>) {
    this.clear();
    this.scale = state.scale;
    this.seed(cloneState(state.marks), state.scale);
    this.processed = state.processed;
  }

  managedBytes(recentMarks: number) {
    return (
      this.tiles.size * (tileSize * this.ratio) ** 2 * 4 +
      Math.max(0, this.archived - recentMarks) * 136 +
      this.references * 8
    );
  }

  clear() {
    this.tiles.clear();
    this.records.clear();
    this.archived = 0;
    this.references = 0;
    this.processed = 0;
  }

  /** Seed settled marks without forcing them through the live tire history limit. */
  seed(marks: readonly TirePaintMark[], pixelsPerMeter: number) {
    for (const mark of marks)
      if (this.overPuddle === null || !!mark.overPuddle === this.overPuddle)
        this.indexMark(mark, pixelsPerMeter);
  }

  draw(
    context: CanvasRenderingContext2D,
    marks: readonly TirePaintMark[],
    totalMarks: number,
    scrollX: number,
    scrollY: number,
    width: number,
    height: number,
    pixelsPerMeter: number,
    ratio: number,
    opacity: number,
  ) {
    if (totalMarks < this.processed) this.clear();
    if (this.ratio !== ratio || this.scale !== pixelsPerMeter) {
      this.tiles.clear();
      this.ratio = ratio;
      this.scale = pixelsPerMeter;
    }
    // The bounded source array can roll while the per-tile archive retains ink.
    const fresh = Math.min(marks.length, totalMarks - this.processed);
    for (let index = marks.length - fresh; index < marks.length; index++) {
      const mark = marks[index];
      if (this.overPuddle === null || !!mark.overPuddle === this.overPuddle)
        this.indexMark(mark, pixelsPerMeter);
    }
    this.processed = totalMarks;
    if (!this.archived) return;
    const left = Math.floor(scrollX / tileSize);
    const right = Math.floor((scrollX + width) / tileSize);
    const top = Math.floor(scrollY / tileSize);
    const bottom = Math.floor((scrollY + height) / tileSize);
    const visible = new Set<string>();
    context.save();
    context.globalAlpha = opacity;
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const key = `${x},${y}`;
        visible.add(key);
        const records = this.records.get(key);
        if (!records?.length) continue;
        let tile = this.tiles.get(key);
        if (!tile) {
          tile = this.createTile(x, y);
          recordDriveCount('tire tile rebuilds');
          // Tiles entering the viewport are restored at the same resolution.
          for (const mark of records) this.stroke(tile, mark, pixelsPerMeter);
          this.tiles.set(key, tile);
        }
        recordDriveCount('tire tile composites');
        context.drawImage(
          tile.canvas,
          x * tileSize - scrollX,
          y * tileSize - scrollY,
          tileSize,
          tileSize,
        );
      }
    context.restore();

    if (this.tiles.size > maxTiles)
      for (const key of this.tiles.keys()) {
        if (this.tiles.size <= maxTiles) break;
        if (!visible.has(key)) this.tiles.delete(key);
      }
  }

  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    for (const key of this.records.keys()) {
      const [x, y] = key.split(',').map(Number);
      if (
        (x + 1) * tileSize < bounds.x ||
        x * tileSize > bounds.x + bounds.width ||
        (y + 1) * tileSize < bounds.y ||
        y * tileSize > bounds.y + bounds.height
      ) {
        this.records.delete(key);
        this.tiles.delete(key);
      }
    }
    this.archived = new Set([...this.records.values()].flat()).size;
    this.references = [...this.records.values()].reduce((n, r) => n + r.length, 0);
  }
  private indexMark(mark: TirePaintMark, pixelsPerMeter: number) {
    this.archived++;
    const halfWidth = mark.widthM * Math.max(32, pixelsPerMeter) * 0.38 + 2;
    const left = Math.floor((Math.min(mark.from.x, mark.point.x) - halfWidth) / tileSize);
    const right = Math.floor((Math.max(mark.from.x, mark.point.x) + halfWidth) / tileSize);
    const top = Math.floor((Math.min(mark.from.y, mark.point.y) - halfWidth) / tileSize);
    const bottom = Math.floor((Math.max(mark.from.y, mark.point.y) + halfWidth) / tileSize);
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const key = `${x},${y}`;
        let records = this.records.get(key);
        if (!records) {
          records = [];
          this.records.set(key, records);
        }
        records.push(mark);
        this.references++;
        const tile = this.tiles.get(key);
        if (tile) this.stroke(tile, mark, pixelsPerMeter);
      }
  }

  private createTile(x: number, y: number): Tile {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(tileSize * this.ratio);
    canvas.height = Math.ceil(tileSize * this.ratio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Joy Ride tire marks require a 2D canvas context');
    context.setTransform(
      this.ratio,
      0,
      0,
      this.ratio,
      -x * tileSize * this.ratio,
      -y * tileSize * this.ratio,
    );
    return { canvas, context };
  }

  private stroke(tile: Tile, mark: TirePaintMark, pixelsPerMeter: number) {
    recordDriveCount('tire mark strokes');
    const context = tile.context;
    drawLiquidTread(
      context,
      mark,
      mark.from,
      mark.point,
      mark.widthM * pixelsPerMeter * 0.76,
      pixelsPerMeter,
    );
  }
}
