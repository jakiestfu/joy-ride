import type { TextFragment } from './artwork-types';
import type { BurnSpriteCache } from '../combustion/burn-sprite-cache';
import { recordDriveCount } from '../../rendering/performance';

type Slot = {
  index: number;
  bitmap: HTMLCanvasElement;
  revision: number;
  /** Packed burn color, or -1 for the piece's own pixels. */
  tint: number;
  phase: number;
  used: number;
};

/** Piece bitmaps are at most 15 CSS px at 2x; slots keep a transparent gutter. */
const slotSize = 32;
const columns = 64;
const growRows = 8;
const maxRows = 64;
const updatesPerFrame = 192;
const unusedFrames = 60;

/**
 * Loose fragments drawn from one shared canvas cost the browser one texture instead
 * of one small canvas each, and their draws batch on the GPU. Each slot holds a
 * piece's current look: its own bitmap, or the dithered burn silhouette that
 * `BurnSpriteCache` would produce, recolored in place only when that look changes.
 */
export class FragmentAtlas {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private slots = new Map<TextFragment, Slot>();
  private free: number[] = [];
  private rows = 0;
  private next = 0;
  private frame = 0;
  private updates = 0;
  private nextPhase = 0;

  constructor(private readonly colors: BurnSpriteCache) {}

  beginFrame() {
    this.frame++;
    this.updates = 0;
  }

  /**
   * Bring a piece's slot up to date. Call for every piece before any `draw` in a frame:
   * writing to the atlas after the frame has drawn from it makes the browser copy the
   * whole atlas texture to preserve the earlier draws.
   */
  prepare(piece: TextFragment, brightness: number, color: string) {
    const bitmap = piece.bitmap;
    if (!bitmap || bitmap.width > slotSize - 2 || bitmap.height > slotSize - 2) return;
    let slot = this.slots.get(piece);
    if (!slot) {
      if (this.updates >= updatesPerFrame) return;
      const index = this.allocate();
      if (index === null) return;
      slot = { index, bitmap, revision: -1, tint: -2, phase: this.nextPhase, used: 0 };
      this.nextPhase = (this.nextPhase + 0.61803398875) % 1;
      this.slots.set(piece, slot);
    }
    slot.used = this.frame;
    let tint = -1;
    if (brightness < 1) {
      const [red, green, blue] = this.colors.rgb(color);
      const level = Math.max(0, Math.min(1, Math.round(brightness * 32 + slot.phase - 0.5) / 32));
      tint =
        (Math.round(red * level) << 16) |
        (Math.round(green * level) << 8) |
        Math.round(blue * level);
    }
    const revision = piece.fireRevision ?? 0;
    const current = slot.bitmap === bitmap && slot.revision === revision && slot.tint === tint;
    // Over budget, a painted slot keeps its previous look for a frame rather than stall.
    if (current || (this.updates >= updatesPerFrame && slot.tint !== -2)) return;
    this.paint(slot, bitmap, tint);
    slot.bitmap = bitmap;
    slot.revision = revision;
    slot.tint = tint;
  }

  /** Draw a prepared piece at the current transform's origin; false means the caller draws it. */
  draw(ctx: CanvasRenderingContext2D, piece: TextFragment): boolean {
    const slot = this.slots.get(piece);
    if (!slot || slot.tint === -2 || slot.used !== this.frame || slot.bitmap !== piece.bitmap)
      return false;
    const x = (slot.index % columns) * slotSize + 1;
    const y = Math.floor(slot.index / columns) * slotSize + 1;
    ctx.drawImage(
      this.canvas!,
      x,
      y,
      slot.bitmap.width,
      slot.bitmap.height,
      0,
      0,
      piece.source.width,
      piece.source.height,
    );
    return true;
  }

  endFrame() {
    for (const [piece, slot] of this.slots)
      if (this.frame - slot.used > unusedFrames) {
        this.slots.delete(piece);
        this.free.push(slot.index);
      }
  }

  clear() {
    this.slots.clear();
    this.free = [];
    this.next = 0;
    this.rows = 0;
    if (this.canvas) this.canvas.width = this.canvas.height = 0;
    this.canvas = this.context = null;
  }

  get bytes() {
    return this.canvas ? this.canvas.width * this.canvas.height * 4 : 0;
  }

  private allocate(): number | null {
    const reused = this.free.pop();
    if (reused !== undefined) return reused;
    if (this.next >= this.rows * columns && !this.grow()) return null;
    return this.next++;
  }

  /** Grow downward so existing slot coordinates stay valid. */
  private grow() {
    if (this.rows >= maxRows) return false;
    const rows = Math.min(maxRows, this.rows + Math.max(growRows, this.rows));
    const canvas = document.createElement('canvas');
    canvas.width = columns * slotSize;
    canvas.height = rows * slotSize;
    const context = canvas.getContext('2d');
    if (!context) return false;
    if (this.canvas) context.drawImage(this.canvas, 0, 0);
    if (this.canvas) this.canvas.width = this.canvas.height = 0;
    this.canvas = canvas;
    this.context = context;
    this.rows = rows;
    return true;
  }

  private paint(slot: Slot, bitmap: HTMLCanvasElement, tint: number) {
    const context = this.context!;
    const x = (slot.index % columns) * slotSize;
    const y = Math.floor(slot.index / columns) * slotSize;
    context.save();
    // Composite modes such as source-in affect the whole canvas outside their shape.
    context.beginPath();
    context.rect(x, y, slotSize, slotSize);
    context.clip();
    context.clearRect(x, y, slotSize, slotSize);
    context.drawImage(bitmap, x + 1, y + 1);
    if (tint >= 0) {
      context.globalCompositeOperation = 'source-in';
      context.fillStyle = `rgb(${tint >> 16} ${(tint >> 8) & 255} ${tint & 255})`;
      context.fillRect(x, y, slotSize, slotSize);
    }
    context.restore();
    this.updates++;
    recordDriveCount('fragment atlas updates');
  }
}
