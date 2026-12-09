import type { Vec2 } from '../../vehicle/simulation';
import { overlayZIndex } from '../scene/page-layers';
import { pageScroll } from '../scene/page-scroll';

type Rect = { x: number; y: number; width: number; height: number };
type VehicleCover = { point: Vec2; radius: number };
type Tile = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; visible: boolean };

/** Restores vehicle occlusion where native content above a liquid overlaps a vehicle. */
export class LiquidTextVehicleLayer {
  private bounds: readonly Rect[] = [];
  private tiles = new Map<number, Tile>();
  private dpr = 1;
  private scale = 1;
  private documentOrigin = { x: 0, y: 0 };

  private measureDocumentOrigin() {
    const body = document.body;
    const bounds = body.getBoundingClientRect();
    const scroll = pageScroll();
    this.documentOrigin = {
      x: bounds.left + scroll.x + body.clientLeft,
      y: bounds.top + scroll.y + body.clientTop,
    };
  }

  setAbsoluteViewport() {
    this.measureDocumentOrigin();
    for (const tile of this.tiles.values()) tile.canvas.style.position = 'absolute';
  }

  setBounds(bounds: readonly Rect[]) {
    this.bounds = bounds;
    for (const [index, tile] of this.tiles)
      if (index >= bounds.length) {
        tile.canvas.remove();
        this.tiles.delete(index);
      }
  }

  resize(_width: number, _height: number, dpr: number, scale: number) {
    this.dpr = dpr;
    this.scale = scale;
    this.measureDocumentOrigin();
  }

  private tile(index: number) {
    let tile = this.tiles.get(index);
    if (tile) return tile;
    const canvas = document.createElement('canvas');
    canvas.dataset.jrLiquidTextVehicle = '';
    canvas.dataset.jrOverlay = '';
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Joy Ride requires a 2D canvas context.');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      pointerEvents: 'none',
      zIndex: overlayZIndex('foreground'),
      transformOrigin: '0 0',
      display: 'none',
    });
    document.body.append(canvas);
    tile = { canvas, context, visible: false };
    this.tiles.set(index, tile);
    return tile;
  }

  draw(
    project: (point: Vec2) => Vec2,
    vehicles: readonly VehicleCover[],
    shake: Vec2,
    paintVehicle: (context: CanvasRenderingContext2D) => void,
  ) {
    for (let index = 0; index < this.bounds.length; index++) {
      const bounds = this.bounds[index];
      const start = project({ x: bounds.x, y: bounds.y });
      const end = project({ x: bounds.x + bounds.width, y: bounds.y + bounds.height });
      const x = start.x,
        y = start.y,
        width = end.x - x,
        height = end.y - y;
      const overlaps = vehicles.some(
        ({ point, radius }) =>
          point.x >= x - radius &&
          point.x <= x + width + radius &&
          point.y >= y - radius &&
          point.y <= y + height + radius,
      );
      if (!overlaps || width <= 0 || height <= 0) {
        const existing = this.tiles.get(index);
        if (existing?.visible) {
          existing.canvas.style.display = 'none';
          existing.visible = false;
        }
        continue;
      }
      const tile = this.tile(index);
      const { canvas, context } = tile;
      const bitmapWidth = Math.max(1, Math.ceil(width * this.dpr));
      const bitmapHeight = Math.max(1, Math.ceil(height * this.dpr));
      if (canvas.width !== bitmapWidth || canvas.height !== bitmapHeight) {
        canvas.width = bitmapWidth;
        canvas.height = bitmapHeight;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      const scroll = pageScroll();
      const translate = `${scroll.x + x * this.scale - this.documentOrigin.x}px ${scroll.y + y * this.scale - this.documentOrigin.y}px`;
      if (canvas.style.translate !== translate) canvas.style.translate = translate;
      if (canvas.style.scale !== String(this.scale)) canvas.style.scale = String(this.scale);
      if (!tile.visible) {
        canvas.style.display = 'block';
        tile.visible = true;
      }
      context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.save();
      context.translate(-x + shake.x, -y + shake.y);
      paintVehicle(context);
      context.restore();
    }
  }

  dispose() {
    for (const tile of this.tiles.values()) tile.canvas.remove();
    this.tiles.clear();
  }
}
