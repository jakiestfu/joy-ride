import type { Glyph, Rect, TextRun } from './artwork-types';
import type { Vec2 } from '../../vehicle/simulation';
import { recordDriveCount } from '../../rendering/performance';

type Layer = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  style: string;
  layout: number;
  /** First glyph's position when built; a uniform layout translation moves the bitmap. */
  anchor: Vec2;
  /** 1 where the bitmap currently contains that glyph. */
  painted: Uint8Array;
  x: number;
  y: number;
  width: number;
  height: number;
  ratio: number;
  used: number;
};

/** Pixels around ink that antialiasing and hinting may touch. */
const inkPad = 2;
const maxLayerPixels = 4_000_000;
const budgetPixels = 24_000_000;
const buildsPerFrame = 3;
/** Beyond this many changed letters, one rebuild is cheaper than clipped repairs. */
const maxRepairs = 24;
const unusedFrames = 180;

/** Letters at rest in their text position, which a layer bitmap can represent. */
export const layeredGlyph = (glyph: Glyph) =>
  !glyph.detached &&
  glyph.base.width > 0 &&
  glyph.base.height > 0 &&
  glyph.offset.x === 0 &&
  glyph.offset.y === 0 &&
  glyph.angle === 0;

const padded = (glyph: Glyph): Rect => {
  const left = Math.min(glyph.ink.x, glyph.base.x) - inkPad;
  const top = Math.min(glyph.ink.y, glyph.base.y) - inkPad;
  return {
    x: left,
    y: top,
    width: Math.max(glyph.ink.x + glyph.ink.width, glyph.base.x + glyph.base.width) + inkPad - left,
    height:
      Math.max(glyph.ink.y + glyph.ink.height, glyph.base.y + glyph.base.height) + inkPad - top,
  };
};

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Hash of glyph positions relative to the first glyph. Detaching a letter or moving
 * the whole run leaves it unchanged; reflow changes it. */
function layoutHash(run: TextRun) {
  const anchor = run.glyphs[0]?.base ?? { x: 0, y: 0 };
  let hash = run.glyphs.length;
  for (const glyph of run.glyphs) {
    hash = Math.imul(hash ^ Math.round((glyph.base.x - anchor.x) * 64), 0x9e3779b1);
    hash = Math.imul(hash ^ Math.round((glyph.base.y - anchor.y) * 64), 0x85ebca77);
    hash = Math.imul(hash ^ Math.round(glyph.ink.width * 64), 0xc2b2ae3d);
  }
  return hash;
}

/**
 * Attached pushable text changes only when a letter leaves, returns, or the layout
 * moves. Each run is rasterized once; a departing letter's padded ink rectangle is
 * cleared and its overlapping neighbours are repainted inside that clip. Frames then
 * draw one bitmap per run instead of one `fillText` per visible letter.
 */
export class AttachedTextLayers {
  private layers = new Map<TextRun, Layer>();
  private frame = 0;
  private builds = 0;
  private pixels = 0;
  private ratio = 1;

  beginFrame(ctx: CanvasRenderingContext2D) {
    this.frame++;
    this.builds = 0;
    const matrix = ctx.getTransform?.();
    // Quantized so easing camera scales do not rebuild every layer every frame.
    this.ratio = matrix
      ? Math.max(0.5, Math.min(3, Math.round(Math.hypot(matrix.a, matrix.b) * 4) / 4))
      : 1;
  }

  /** Draw the run's layered letters. False means the caller must paint them itself. */
  draw(ctx: CanvasRenderingContext2D, run: TextRun, color: string, scroll: Vec2): boolean {
    const style = `${run.font}|${color}|${run.letterSpacing}|${run.baseline}`;
    const layout = layoutHash(run);
    let layer = this.layers.get(run);
    const rebuild =
      !layer ||
      layer.style !== style ||
      layer.layout !== layout ||
      layer.painted.length !== run.glyphs.length;
    if (rebuild || layer!.ratio !== this.ratio) {
      if (this.builds < buildsPerFrame) {
        const built = this.build(run, color, style, layout, layer);
        if (built) layer = built;
        else if (rebuild) return false;
      } else if (rebuild) return false;
      // Otherwise draw the valid bitmap at its previous density until a build slot frees.
    } else this.repair(layer!, run, color);
    layer!.used = this.frame;
    const moved = this.moved(layer!, run);
    ctx.drawImage(
      layer!.canvas,
      layer!.x + moved.x - scroll.x,
      layer!.y + moved.y - scroll.y,
      layer!.width,
      layer!.height,
    );
    return true;
  }

  endFrame() {
    for (const [run, layer] of this.layers)
      if (this.frame - layer.used > unusedFrames) this.release(run, layer);
  }

  clear() {
    for (const [run, layer] of this.layers) this.release(run, layer);
  }

  get bytes() {
    return this.pixels * 4;
  }

  private moved(layer: Layer, run: TextRun): Vec2 {
    const anchor = run.glyphs[0]?.base ?? layer.anchor;
    return { x: anchor.x - layer.anchor.x, y: anchor.y - layer.anchor.y };
  }

  private release(run: TextRun, layer: Layer) {
    this.pixels -= layer.canvas.width * layer.canvas.height;
    layer.canvas.width = layer.canvas.height = 0;
    this.layers.delete(run);
  }

  private build(
    run: TextRun,
    color: string,
    style: string,
    layout: number,
    previous?: Layer,
  ): Layer | null {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const glyph of run.glyphs) {
      if (glyph.base.width <= 0 || glyph.base.height <= 0) continue;
      const rect = padded(glyph);
      left = Math.min(left, rect.x);
      top = Math.min(top, rect.y);
      right = Math.max(right, rect.x + rect.width);
      bottom = Math.max(bottom, rect.y + rect.height);
    }
    if (!(right > left && bottom > top)) return null;
    const ratio = this.ratio;
    // Align the bitmap to device pixels so letters keep their sub-pixel phase.
    const x = Math.floor(left * ratio) / ratio;
    const y = Math.floor(top * ratio) / ratio;
    const pixelWidth = Math.ceil((right - x) * ratio);
    const pixelHeight = Math.ceil((bottom - y) * ratio);
    const area = pixelWidth * pixelHeight;
    if (area > maxLayerPixels) return null;
    const reclaimed = previous ? previous.canvas.width * previous.canvas.height : 0;
    if (this.pixels - reclaimed + area > budgetPixels && !this.evict(area - reclaimed, run))
      return null;
    const canvas = previous?.canvas ?? document.createElement('canvas');
    const context = previous?.context ?? canvas.getContext('2d');
    if (!context) return null;
    this.pixels += area - reclaimed;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const layer: Layer = {
      canvas,
      context,
      style,
      layout,
      anchor: { ...(run.glyphs[0]?.base ?? { x: 0, y: 0 }) },
      painted: new Uint8Array(run.glyphs.length),
      x,
      y,
      width: pixelWidth / ratio,
      height: pixelHeight / ratio,
      ratio,
      used: this.frame,
    };
    context.setTransform(ratio, 0, 0, ratio, -x * ratio, -y * ratio);
    context.font = run.font;
    context.fillStyle = color;
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    if ('letterSpacing' in context) context.letterSpacing = run.letterSpacing;
    for (let index = 0; index < run.glyphs.length; index++) {
      const glyph = run.glyphs[index];
      if (!layeredGlyph(glyph)) continue;
      this.paint(context, run, glyph);
      layer.painted[index] = 1;
    }
    this.layers.set(run, layer);
    this.builds++;
    recordDriveCount('text layer builds');
    return layer;
  }

  /** Repaint only the neighbourhoods of letters that left or returned. */
  private repair(layer: Layer, run: TextRun, color: string) {
    let changed = 0;
    for (let index = 0; index < run.glyphs.length; index++)
      if (layer.painted[index] !== (layeredGlyph(run.glyphs[index]) ? 1 : 0)) changed++;
    if (!changed) return;
    if (changed > maxRepairs && this.builds < buildsPerFrame) {
      this.build(run, color, layer.style, layer.layout, layer);
      return;
    }
    const context = layer.context;
    // Glyph positions are current; the bitmap still holds the layout it was built at.
    const moved = this.moved(layer, run);
    context.setTransform(
      layer.ratio,
      0,
      0,
      layer.ratio,
      -(layer.x + moved.x) * layer.ratio,
      -(layer.y + moved.y) * layer.ratio,
    );
    for (let index = 0; index < run.glyphs.length; index++) {
      const glyph = run.glyphs[index];
      const wanted = layeredGlyph(glyph) ? 1 : 0;
      if (layer.painted[index] === wanted) continue;
      const region = padded(glyph);
      context.save();
      context.beginPath();
      context.rect(region.x, region.y, region.width, region.height);
      context.clip();
      context.clearRect(region.x, region.y, region.width, region.height);
      layer.painted[index] = wanted;
      for (let other = 0; other < run.glyphs.length; other++) {
        const neighbour = run.glyphs[other];
        if (!layer.painted[other] || !intersects(region, padded(neighbour))) continue;
        this.paint(context, run, neighbour);
      }
      context.restore();
    }
    recordDriveCount('text layer repairs', changed);
  }

  private paint(context: CanvasRenderingContext2D, run: TextRun, glyph: Glyph) {
    context.fillText(
      glyph.character,
      glyph.base.x,
      glyph.base.y + glyph.base.height / 2 + run.baseline,
    );
  }

  /** Free least-recently drawn layers from earlier frames until `needed` pixels fit. */
  private evict(needed: number, keep: TextRun) {
    const candidates = [...this.layers]
      .filter(([run, layer]) => run !== keep && layer.used < this.frame)
      .sort((a, b) => a[1].used - b[1].used);
    for (const [run, layer] of candidates) {
      if (this.pixels + needed <= budgetPixels) break;
      this.release(run, layer);
    }
    return this.pixels + needed <= budgetPixels;
  }
}
