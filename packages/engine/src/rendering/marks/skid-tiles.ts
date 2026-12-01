import type { Vec2 } from '../../vehicle/simulation';
import { cloneState } from '../../state/clone-state';
import { recordDriveCount } from '../performance';

export type TreadStamp = {
  point: Vec2;
  direction: Vec2;
  length: number;
  opacity: number;
  shoulder: number;
};

export type SkidPath = {
  /** Asphalt scuffs keep their light ink independently of the page theme. */
  road?: boolean;
  points: Vec2[];
  stamps: TreadStamp[];
  contactStamps: number;
  widthM: number;
  /** Page-space width captured when this mark was laid down. */
  widthPx: number;
  opacity: number;
  nextStamp: number;
  bounds: { left: number; right: number; bottom: number; top: number };
};

const size = 256;
const maxVisibleTiles = 48;
type Tile = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

/** Completed page-fixed skids are rasterized once at device resolution. */
export class SkidTiles {
  private records = new Map<string, SkidPath[]>();
  private tiles = new Map<string, Tile>();
  private paths = 0;
  private pathBytes = 0;
  private references = 0;
  private ratio = 0;
  private theme = '';

  captureState(): SkidPath[] {
    return cloneState([...new Set([...this.records.values()].flat())]);
  }

  restoreState(
    paths: readonly SkidPath[],
    render: (context: CanvasRenderingContext2D, path: SkidPath) => void,
  ) {
    this.clear();
    for (const path of cloneState(paths)) this.add(path, render);
  }

  get managedBytes() {
    return this.tiles.size * (size * this.ratio) ** 2 * 4 + this.pathBytes + this.references * 8;
  }

  clear() {
    this.records.clear();
    this.tiles.clear();
    this.paths = 0;
    this.pathBytes = 0;
    this.references = 0;
  }

  add(path: SkidPath, render: (context: CanvasRenderingContext2D, path: SkidPath) => void) {
    this.paths++;
    this.pathBytes += 96 + path.points.length * 24 + path.stamps.length * 64;
    const pad = Math.max(2, path.widthPx) * 2;
    const left = Math.floor((path.bounds.left - pad) / size);
    const right = Math.floor((path.bounds.right + pad) / size);
    const top = Math.floor((path.bounds.bottom - pad) / size);
    const bottom = Math.floor((path.bounds.top + pad) / size);
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const key = `${x},${y}`;
        let records = this.records.get(key);
        if (!records) {
          records = [];
          this.records.set(key, records);
        }
        records.push(path);
        this.references++;
        const tile = this.tiles.get(key);
        if (tile) render(tile.context, path);
      }
  }

  draw(
    context: CanvasRenderingContext2D,
    scrollX: number,
    scrollY: number,
    width: number,
    height: number,
    ratio: number,
    theme: string,
    opacity: number,
    render: (context: CanvasRenderingContext2D, path: SkidPath) => void,
  ) {
    if (!this.paths) return;
    if (this.ratio !== ratio || this.theme !== theme) {
      this.tiles.clear();
      this.ratio = ratio;
      this.theme = theme;
    }
    const left = Math.floor(scrollX / size),
      right = Math.floor((scrollX + width) / size);
    const top = Math.floor(scrollY / size),
      bottom = Math.floor((scrollY + height) / size);
    const visible = new Set<string>();
    context.save();
    context.globalAlpha = opacity;
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const key = `${x},${y}`;
        const records = this.records.get(key);
        if (!records?.length) continue;
        visible.add(key);
        let tile = this.tiles.get(key);
        if (!tile) {
          tile = this.createTile(x, y);
          recordDriveCount('skid tile rebuilds');
          for (const path of records) render(tile.context, path);
          this.tiles.set(key, tile);
        }
        recordDriveCount('skid tile composites');
        context.drawImage(tile.canvas, x * size - scrollX, y * size - scrollY, size, size);
      }
    context.restore();
    if (this.tiles.size > maxVisibleTiles)
      for (const key of this.tiles.keys()) {
        if (this.tiles.size <= maxVisibleTiles) break;
        if (!visible.has(key)) this.tiles.delete(key);
      }
  }

  /** Canvas worlds retire distant history; page worlds keep their existing persistence. */
  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    for (const key of this.records.keys()) {
      const [x, y] = key.split(',').map(Number);
      if (
        (x + 1) * size < bounds.x ||
        x * size > bounds.x + bounds.width ||
        (y + 1) * size < bounds.y ||
        y * size > bounds.y + bounds.height
      ) {
        this.records.delete(key);
        this.tiles.delete(key);
      }
    }
    const paths = new Set([...this.records.values()].flat());
    this.paths = paths.size;
    this.references = [...this.records.values()].reduce((n, r) => n + r.length, 0);
    this.pathBytes = [...paths].reduce(
      (n, p) => n + 96 + p.points.length * 24 + p.stamps.length * 64,
      0,
    );
  }
  private createTile(x: number, y: number): Tile {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(size * this.ratio);
    canvas.height = Math.ceil(size * this.ratio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Joy Ride skid tiles require a 2D canvas context');
    context.setTransform(
      this.ratio,
      0,
      0,
      this.ratio,
      -x * size * this.ratio,
      -y * size * this.ratio,
    );
    context.lineCap = 'round';
    context.lineJoin = 'round';
    return { canvas, context };
  }
}
