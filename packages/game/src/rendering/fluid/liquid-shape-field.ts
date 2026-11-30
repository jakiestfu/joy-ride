import {
  liquidConfig,
  liquidFamily,
  type LiquidColor,
  type LiquidKind,
} from '../../physics/liquid/liquid-config';
import type { Vec2 } from '../../vehicle/simulation';
import { colorToPigment, pigmentToColor } from './pigment-color';
import type { LiquidElementProfile } from './liquid-footprint';
import { recordDriveCount, recordDriveTiming } from '../performance';
import { liquidSpray } from './liquid-spray';
import { drawLiquidSplatter, splatterReach, type LiquidSplatterDrop } from './liquid-splatter';
import {
  liquidAppearance,
  presentLiquidPixel,
  type LiquidAppearance,
} from './liquid-material-presentation';

type Droplet = LiquidSplatterDrop;
type Bounds = { left: number; top: number; right: number; bottom: number };
const splatterResolution = 2;

function copySplatterCanvas(source: HTMLCanvasElement | null) {
  if (!source) return null;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.getContext('2d')?.drawImage(source, 0, 0);
  return canvas;
}

export type LiquidShapeState = {
  width: number;
  height: number;
  cellSizePx: number;
  active: Bounds | null;
  pulled: boolean;
  authored: Uint8Array;
  deposited: Uint8Array;
  pigment: Float32Array;
  colorPixels: Uint8Array;
  outline: Float32Array;
  spring: Float32Array;
  velocity: Float32Array;
  drops: Droplet[];
  splatterRemainder: number;
  splatterBounds: Bounds | null;
  splatterImage: HTMLCanvasElement | null;
  drawnDrops: number;
  color: LiquidColor;
  dispose: () => void;
};

const clamp = (n: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, n));
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const mix = (a: number, b: number, weight: number) => a + (b - a) * weight;
const edgeDirections = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const diagonalDirections = [
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
  [-0.7, -0.7],
] as const;

/** One wet outline for HTML seeds and dispensed liquid. Only deposition adds area. */
export class LiquidShapeField {
  readonly canvas = document.createElement('canvas');
  private splatterCanvas: HTMLCanvasElement | null = null;
  private splatterBounds: Bounds | null = null;
  private drawnDrops = 0;
  private readonly transientSpray: boolean;
  private transientDirty = false;
  readonly material: { thickness: number; deformation: number; alpha: number };
  private authored: Uint8Array;
  private deposited: Uint8Array;
  private pigment: Float32Array;
  private colorPixels: Uint8Array;
  private basePixels: Uint32Array | null;
  private outline: Float32Array;
  private spring: Float32Array;
  private velocity: Float32Array;
  private drops: Droplet[] = [];
  private splatterRemainder = 0;
  private burnDecay = new Float32Array(0);
  private revision = 0;
  private pulled = false;
  private maxOutline = 0;
  private presented = -1;
  private active: Bounds | null = null;
  private activeCells = new Set<number>();
  private outlineCells = new Set<number>();
  private wetBounds: Bounds | null = null;
  private renderedBounds: Bounds | null = null;
  private dirtyBounds: Bounds | null = null;
  private fullDirty = true;
  private color: LiquidColor;
  private readonly appearance: LiquidAppearance;
  private cellSizePx = 1;
  private listeners = new Set<() => void>();

  constructor(
    readonly kind: LiquidKind,
    public width: number,
    public height: number,
    color: LiquidColor,
    readonly profile?: LiquidElementProfile,
  ) {
    this.transientSpray = liquidFamily(kind) === 'water';
    this.color = [...color] as unknown as LiquidColor;
    this.appearance = liquidAppearance(kind);
    const material = liquidConfig[kind];
    this.material = {
      thickness: material.thickness,
      deformation: profile?.deformation ?? material.deformation,
      alpha: profile?.opacity ?? material.alpha,
    };
    const size = width * height;
    this.authored = new Uint8Array(size);
    this.deposited = new Uint8Array(size);
    this.pigment = new Float32Array(size * 4);
    this.colorPixels = new Uint8Array(size * 3);
    this.basePixels = littleEndian && !this.appearance.shaded ? new Uint32Array(size) : null;
    this.outline = new Float32Array(size * 2);
    this.spring = new Float32Array(size * 2);
    this.velocity = new Float32Array(size * 2);
    this.canvas.width = width;
    this.canvas.height = height;
  }

  get shapeRevision() {
    return this.revision;
  }

  get displaced() {
    return this.pulled || this.active !== null;
  }

  get moving() {
    return this.active !== null;
  }

  get hasSplatter() {
    return this.drops.length > 0 || this.splatterCanvas !== null;
  }

  get hasDeposits() {
    return this.deposited.some((alpha) => alpha > 0);
  }

  get managedBytes() {
    return (
      this.authored.byteLength +
      this.deposited.byteLength +
      this.pigment.byteLength +
      this.colorPixels.byteLength +
      (this.basePixels?.byteLength ?? 0) +
      this.outline.byteLength +
      this.spring.byteLength +
      this.velocity.byteLength +
      this.canvas.width * this.canvas.height * 4 +
      (this.splatterCanvas ? this.splatterCanvas.width * this.splatterCanvas.height * 4 : 0)
    );
  }

  setCellSize(pixels: number) {
    this.cellSizePx = Math.max(0.01, pixels);
  }

  configure(color: LiquidColor, profile?: LiquidElementProfile) {
    this.color = [...color] as unknown as LiquidColor;
    this.material.deformation = profile?.deformation ?? liquidConfig[this.kind].deformation;
    const alpha = profile?.opacity ?? liquidConfig[this.kind].alpha;
    if (alpha !== this.material.alpha) {
      this.material.alpha = alpha;
      this.rebuildBasePixels();
    }
    this.changed();
  }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(bounds?: Bounds) {
    if (!bounds) {
      this.fullDirty = true;
      this.dirtyBounds = null;
    } else if (!this.fullDirty) {
      this.dirtyBounds = this.dirtyBounds
        ? {
            left: Math.min(this.dirtyBounds.left, bounds.left),
            top: Math.min(this.dirtyBounds.top, bounds.top),
            right: Math.max(this.dirtyBounds.right, bounds.right),
            bottom: Math.max(this.dirtyBounds.bottom, bounds.bottom),
          }
        : { ...bounds };
    }
    this.revision++;
    for (const listener of this.listeners) listener();
  }

  private alphaAt(index: number) {
    return Math.max(this.authored[index], this.deposited[index]);
  }

  private refreshBasePixel(index: number) {
    if (!this.basePixels) return;
    const alpha = this.alphaAt(index);
    const color = index * 3;
    this.basePixels[index] =
      (Math.round(alpha * this.material.alpha) << 24) |
      (this.colorPixels[color + 2] << 16) |
      (this.colorPixels[color + 1] << 8) |
      this.colorPixels[color];
  }

  private rebuildBasePixels() {
    if (!this.basePixels) return;
    for (let index = 0; index < this.width * this.height; index++) this.refreshBasePixel(index);
  }

  private wetAt(x: number, y: number) {
    const column = Math.floor(x);
    const row = Math.floor(y);
    return (
      column >= 0 &&
      row >= 0 &&
      column < this.width &&
      row < this.height &&
      this.alphaAt(row * this.width + column) >= 24
    );
  }

  private includeWetBounds(bounds: Bounds) {
    this.wetBounds = this.wetBounds
      ? {
          left: Math.min(this.wetBounds.left, bounds.left),
          top: Math.min(this.wetBounds.top, bounds.top),
          right: Math.max(this.wetBounds.right, bounds.right),
          bottom: Math.max(this.wetBounds.bottom, bounds.bottom),
        }
      : bounds;
  }

  private rebuildWetBounds() {
    let left = this.width,
      top = this.height,
      right = -1,
      bottom = -1;
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++)
        if (this.alphaAt(y * this.width + x)) {
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
    this.wetBounds = right >= left ? { left, top, right, bottom } : null;
  }

  private componentAt(data: Float32Array, point: Vec2, channel: number, stride: number) {
    const x = clamp(point.x - 0.5, 0, this.width - 1);
    const y = clamp(point.y - 0.5, 0, this.height - 1);
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      x1 = Math.min(this.width - 1, x0 + 1),
      y1 = Math.min(this.height - 1, y0 + 1),
      tx = x - x0,
      ty = y - y0;
    const a = data[(y0 * this.width + x0) * stride + channel],
      b = data[(y0 * this.width + x1) * stride + channel],
      c = data[(y1 * this.width + x0) * stride + channel],
      d = data[(y1 * this.width + x1) * stride + channel];
    return mix(mix(a, b, tx), mix(c, d, tx), ty);
  }

  offsetAt(point: Vec2, persistent = true): Vec2 {
    return {
      x:
        this.componentAt(this.spring, point, 0, 2) +
        (persistent ? this.componentAt(this.outline, point, 0, 2) : 0),
      y:
        this.componentAt(this.spring, point, 1, 2) +
        (persistent ? this.componentAt(this.outline, point, 1, 2) : 0),
    };
  }

  private sourcePoint(point: Vec2) {
    const offset = this.offsetAt(point);
    return { x: point.x - offset.x, y: point.y - offset.y };
  }

  private rawCoverage(point: Vec2) {
    return this.rawCoverageXY(point.x, point.y);
  }

  private rawCoverageXY(pointX: number, pointY: number) {
    if (pointX < 0 || pointY < 0 || pointX >= this.width || pointY >= this.height) return 0;
    const x = clamp(pointX - 0.5, 0, this.width - 1),
      y = clamp(pointY - 0.5, 0, this.height - 1);
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      x1 = Math.min(this.width - 1, x0 + 1),
      y1 = Math.min(this.height - 1, y0 + 1),
      tx = x - x0,
      ty = y - y0;
    return (
      mix(
        mix(this.alphaAt(y0 * this.width + x0), this.alphaAt(y0 * this.width + x1), tx),
        mix(this.alphaAt(y1 * this.width + x0), this.alphaAt(y1 * this.width + x1), tx),
        ty,
      ) / 255
    );
  }

  densityAt(point: Vec2) {
    if (point.x < 0 || point.y < 0 || point.x >= this.width || point.y >= this.height) return 0;
    return this.rawCoverage(this.sourcePoint(point));
  }

  colorAt(point: Vec2): LiquidColor {
    const source = this.sourcePoint(point);
    const index =
      clamp(Math.floor(source.y), 0, this.height - 1) * this.width +
      clamp(Math.floor(source.x), 0, this.width - 1);
    return this.alphaAt(index)
      ? [
          this.colorPixels[index * 3],
          this.colorPixels[index * 3 + 1],
          this.colorPixels[index * 3 + 2],
        ]
      : this.color;
  }

  captureFuel() {
    const fuel = new Float32Array(this.width * this.height);
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++)
        fuel[y * this.width + x] = this.densityAt({ x: x + 0.5, y: y + 0.5 });
    return fuel;
  }

  inspectState() {
    const fuel = this.captureFuel();
    let volume = 0,
      minimum = Infinity,
      maximum = 0;
    for (const value of fuel) {
      volume += value;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
    return { volume, minimum, maximum, finite: Number.isFinite(volume) };
  }

  private setPigment(
    index: number,
    color: LiquidColor,
    weight: number,
    incoming = colorToPigment(color),
  ) {
    const at = index * 4;
    if (weight >= 1 || !this.alphaAt(index))
      for (let channel = 0; channel < 4; channel++) this.pigment[at + channel] = incoming[channel];
    else
      for (let channel = 0; channel < 4; channel++)
        this.pigment[at + channel] = mix(this.pigment[at + channel], incoming[channel], weight);
    const result = pigmentToColor([
      this.pigment[at],
      this.pigment[at + 1],
      this.pigment[at + 2],
      this.pigment[at + 3],
    ]);
    for (let channel = 0; channel < 3; channel++)
      this.colorPixels[index * 3 + channel] = Math.round(result[channel]);
    this.refreshBasePixel(index);
  }

  seedMask(mask: Uint8Array, _depth: number, _amount: number, color: LiquidColor = this.color) {
    if (mask.length !== this.width * this.height)
      throw new RangeError('Liquid seed must match the field resolution');
    this.authored.set(mask);
    const pigment = colorToPigment(color);
    let left = this.width;
    let top = this.height;
    let right = -1;
    let bottom = -1;
    for (let index = 0; index < mask.length; index++) {
      if (mask[index] && !this.deposited[index]) {
        this.pigment.set(pigment, index * 4);
        this.colorPixels.set(color, index * 3);
      }
      this.refreshBasePixel(index);
      if (!mask[index] && !this.deposited[index]) continue;
      const x = index % this.width;
      const y = (index - x) / this.width;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    this.wetBounds = right >= left ? { left, top, right, bottom } : null;
    this.changed();
  }

  removeSeed() {
    this.authored.fill(0);
    this.rebuildBasePixels();
    this.rebuildWetBounds();
    this.changed();
  }

  /** Add a continuous, tapered swept deposit to the existing outline. */
  pour(
    amount: number,
    _seed: number,
    point: Vec2,
    radius: number,
    _flow: Vec2,
    color: LiquidColor = this.color,
    from: Vec2 = point,
    fromRadius = radius,
  ) {
    if (!(amount > 0)) return;
    point = this.sourcePoint(point);
    from = this.sourcePoint(from);
    const minX = Math.max(0, Math.floor(Math.min(from.x - fromRadius, point.x - radius) - 2));
    const maxX = Math.min(
      this.width - 1,
      Math.ceil(Math.max(from.x + fromRadius, point.x + radius) + 2),
    );
    const minY = Math.max(0, Math.floor(Math.min(from.y - fromRadius, point.y - radius) - 2));
    const maxY = Math.min(
      this.height - 1,
      Math.ceil(Math.max(from.y + fromRadius, point.y + radius) + 2),
    );
    const axisX = point.x - from.x,
      axisY = point.y - from.y,
      length2 = Math.max(0.000001, axisX * axisX + axisY * axisY);
    const incomingPigment = colorToPigment(color);
    let touched = false;
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        const t = clamp(((px - from.x) * axisX + (py - from.y) * axisY) / length2, 0, 1);
        const cx = mix(from.x, point.x, t),
          cy = mix(from.y, point.y, t),
          localRadius = mix(fromRadius, radius, t);
        const distance = Math.hypot(px - cx, py - cy);
        const alpha = Math.round(clamp(localRadius + 0.5 - distance, 0, 1) * 255);
        if (!alpha) continue;
        const index = y * this.width + x;
        const prior = this.alphaAt(index);
        const alreadySameColor =
          this.colorPixels[index * 3] === color[0] &&
          this.colorPixels[index * 3 + 1] === color[1] &&
          this.colorPixels[index * 3 + 2] === color[2];
        if (alpha <= this.deposited[index] && prior && alreadySameColor) continue;
        if (!prior || alreadySameColor) {
          this.pigment.set(incomingPigment, index * 4);
          this.colorPixels.set(color, index * 3);
        } else
          this.setPigment(
            index,
            color,
            clamp((amount * alpha) / (prior * 2), 0, 1),
            incomingPigment,
          );
        this.deposited[index] = Math.max(this.deposited[index], alpha);
        this.refreshBasePixel(index);
        touched = true;
      }
    if (!touched) return;
    this.includeWetBounds({ left: minX, top: minY, right: maxX, bottom: maxY });
    this.changed();
  }

  transferPigment(from: Vec2, to: Vec2, radius: number, color: LiquidColor, strength: number) {
    if (!(strength > 0)) return;
    const incoming = colorToPigment(color);
    let left = this.width,
      top = this.height,
      right = -1,
      bottom = -1;
    this.eachContactPixel(
      from,
      to,
      radius,
      (index, weight, px, py) => {
        if (!this.alphaAt(index)) return;
        this.setPigment(index, color, clamp(weight * strength, 0, 1), incoming);
        const x = Math.floor(px),
          y = Math.floor(py);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      },
      Math.max(2, radius * 1.1),
    );
    if (right >= left) {
      const reach = Math.ceil(this.maxOutline + 8 / this.cellSizePx) + 2;
      this.changed({
        left: left - reach,
        top: top - reach,
        right: right + reach,
        bottom: bottom + reach,
      });
    }
  }

  private eachContactPixel(
    from: Vec2,
    to: Vec2,
    radius: number,
    visit: (index: number, weight: number, x: number, y: number) => void,
    reach = Math.max(2, radius * 1.8, (24 * this.material.deformation + 2) / this.cellSizePx),
  ) {
    const wet = this.wetBounds;
    const wetReach = reach + (this.pulled || this.active ? 8 / this.cellSizePx : 0);
    const left = Math.max(
      0,
      Math.floor(Math.min(from.x, to.x) - reach),
      wet ? Math.floor(wet.left - wetReach) : 0,
    );
    const right = Math.min(
      this.width - 1,
      Math.ceil(Math.max(from.x, to.x) + reach),
      wet ? Math.ceil(wet.right + wetReach) : this.width - 1,
    );
    const top = Math.max(
      0,
      Math.floor(Math.min(from.y, to.y) - reach),
      wet ? Math.floor(wet.top - wetReach) : 0,
    );
    const bottom = Math.min(
      this.height - 1,
      Math.ceil(Math.max(from.y, to.y) + reach),
      wet ? Math.ceil(wet.bottom + wetReach) : this.height - 1,
    );
    const dx = to.x - from.x,
      dy = to.y - from.y,
      length2 = Math.max(0.000001, dx * dx + dy * dy),
      reach2 = reach * reach;
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        const t = clamp(((px - from.x) * dx + (py - from.y) * dy) / length2, 0, 1);
        const distanceX = px - from.x - dx * t,
          distanceY = py - from.y - dy * t;
        const distance2 = distanceX * distanceX + distanceY * distanceY;
        if (distance2 >= reach2) continue;
        const weight = 1 - Math.sqrt(distance2) / reach;
        visit(y * this.width + x, weight * weight, px, py);
      }
    return { left, top, right, bottom };
  }

  drag(from: Vec2, to: Vec2, _dt: number, radius = 5.5, _trackOffset = 0) {
    if (this.material.deformation === 0) return;
    const dx = to.x - from.x,
      dy = to.y - from.y;
    if (Math.hypot(dx, dy) < 0.5) return;
    const reach = Math.max(2, radius * 1.8, (24 * this.material.deformation + 2) / this.cellSizePx);
    const tireReach = Math.max(2, radius * 1.8);
    const travelLength = Math.hypot(dx, dy);
    const travelX = dx / travelLength;
    const travelY = dy / travelLength;
    const edgeProbe = Math.max(2, radius * 1.25);
    let touched = false;
    let touchedLeft = this.width,
      touchedTop = this.height,
      touchedRight = -1,
      touchedBottom = -1;
    const bounds = this.eachContactPixel(
      from,
      to,
      radius,
      (index, weight, px, py) => {
        const x = Math.floor(px),
          y = Math.floor(py);
        // A tire can pull a wet edge into dry ground as it leaves a liquid.
        // Crossing from dry ground into a liquid does not move its leading edge.
        if (
          !this.wetAt(px - travelX * edgeProbe, py - travelY * edgeProbe) ||
          this.wetAt(px + travelX * edgeProbe, py + travelY * edgeProbe)
        )
          return;
        const wet = this.alphaAt(index) >= 24;
        let edge = 0;
        for (const [axisX, axisY] of edgeDirections) {
          if (this.wetAt(px + axisX * reach * 0.35, py + axisY * reach * 0.35) !== wet)
            edge = Math.max(edge, 0.65);
          else if (this.wetAt(px + axisX * reach * 0.7, py + axisY * reach * 0.7) !== wet)
            edge = Math.max(edge, 0.3);
          else if (this.wetAt(px + axisX * reach, py + axisY * reach) !== wet)
            edge = Math.max(edge, 0.12);
        }
        if (!wet && edge === 0)
          for (const [axisX, axisY] of diagonalDirections)
            if (this.wetAt(px + axisX * reach, py + axisY * reach)) {
              edge = 0.12;
              break;
            }
        if (!wet && edge === 0) return;
        const drag = this.material.deformation / (0.65 + this.material.thickness * 0.7);
        const at = index * 2;
        this.velocity[at] = clamp(this.velocity[at] + dx * weight * 18 * drag, -90, 90);
        this.velocity[at + 1] = clamp(this.velocity[at + 1] + dy * weight * 18 * drag, -90, 90);
        this.activeCells.add(index);
        if (edge > 0) {
          const maxPull = (24 * this.material.deformation) / this.cellSizePx;
          this.outline[at] = clamp(
            this.outline[at] + dx * weight * drag * edge * 0.48,
            -maxPull,
            maxPull,
          );
          this.outline[at + 1] = clamp(
            this.outline[at + 1] + dy * weight * drag * edge * 0.48,
            -maxPull,
            maxPull,
          );
          this.maxOutline = Math.max(
            this.maxOutline,
            Math.abs(this.outline[at]),
            Math.abs(this.outline[at + 1]),
          );
          this.pulled = true;
          this.outlineCells.add(index);
        }
        touched = true;
        touchedLeft = Math.min(touchedLeft, x);
        touchedTop = Math.min(touchedTop, y);
        touchedRight = Math.max(touchedRight, x);
        touchedBottom = Math.max(touchedBottom, y);
      },
      tireReach,
    );
    if (touched) {
      this.active = this.active
        ? {
            left: Math.min(bounds.left, this.active.left),
            top: Math.min(bounds.top, this.active.top),
            right: Math.max(bounds.right, this.active.right),
            bottom: Math.max(bounds.bottom, this.active.bottom),
          }
        : bounds;
      this.changed({
        left: touchedLeft,
        top: touchedTop,
        right: touchedRight,
        bottom: touchedBottom,
      });
    }
  }

  step(
    dt: number,
    burnRate = 0,
    _burnPoints: readonly { point: Vec2; radius: number }[] = [],
    burnMask?: { size: number; rates: Float32Array },
    burnElapsed = dt,
  ) {
    const elapsed = clamp(dt, 0, 1 / 30);
    if (this.transientSpray && this.drops.length) {
      for (const drop of this.drops) drop.age += elapsed;
      this.drops = this.drops.filter((drop) => drop.age < 0.65);
      if (!this.drops.length) {
        this.splatterCanvas = null;
        this.splatterBounds = null;
      }
      this.drawnDrops = 0;
      this.transientDirty = true;
    }
    if (this.activeCells.size) {
      const damping = Math.exp(-(7 + this.material.thickness * 5) * elapsed);
      let movingLeft = this.width,
        movingTop = this.height,
        movingRight = -1,
        movingBottom = -1;
      for (const index of this.activeCells) {
        const x = index % this.width,
          y = Math.floor(index / this.width);
        let energy = 0;
        for (let channel = 0; channel < 2; channel++) {
          const at = index * 2 + channel;
          const displacement = this.spring[at];
          const previousVelocity = this.velocity[at];
          const velocity = (previousVelocity - displacement * 95 * elapsed) * damping;
          this.velocity[at] = velocity;
          this.spring[at] = clamp(
            displacement + velocity * elapsed,
            -8 / this.cellSizePx,
            8 / this.cellSizePx,
          );
          energy = Math.max(energy, Math.abs(this.spring[at]), Math.abs(velocity) * 0.08);
        }
        movingLeft = Math.min(movingLeft, x);
        movingTop = Math.min(movingTop, y);
        movingRight = Math.max(movingRight, x);
        movingBottom = Math.max(movingBottom, y);
        if (energy < 0.012) {
          const at = index * 2;
          this.spring[at] = this.spring[at + 1] = 0;
          this.velocity[at] = this.velocity[at + 1] = 0;
          this.activeCells.delete(index);
        }
      }
      if (movingRight >= movingLeft)
        this.changed({
          left: movingLeft,
          top: movingTop,
          right: movingRight,
          bottom: movingBottom,
        });
      this.active = this.activeCells.size
        ? { left: movingLeft, top: movingTop, right: movingRight, bottom: movingBottom }
        : null;
    }
    if (burnRate <= 0 && !burnMask) return;
    const wet = this.wetBounds;
    if (!wet) return;
    const size = burnMask?.size ?? 0;
    if (burnMask) {
      if (this.burnDecay.length !== burnMask.rates.length)
        this.burnDecay = new Float32Array(burnMask.rates.length);
      for (let index = 0; index < burnMask.rates.length; index++) {
        const rate = burnRate + burnMask.rates[index];
        this.burnDecay[index] = rate > 0 ? Math.exp(-rate * burnElapsed) : 1;
      }
    }
    const uniformDecay = burnRate > 0 ? Math.exp(-burnRate * burnElapsed) : 1;
    const quarterCells = this.width === size * 4 && this.height === size * 4;
    let left = this.width,
      top = this.height,
      right = -1,
      bottom = -1;
    for (let y = Math.max(0, wet.top); y <= Math.min(this.height - 1, wet.bottom); y++) {
      const rowHeat = burnMask
        ? (quarterCells ? y >> 2 : Math.floor((y * size) / this.height)) * size
        : 0;
      for (let x = Math.max(0, wet.left); x <= Math.min(this.width - 1, wet.right); x++) {
        const index = y * this.width + x;
        if (!this.authored[index] && !this.deposited[index]) continue;
        const offsetAt = index * 2;
        let decay = uniformDecay;
        if (burnMask) {
          const offsetX = this.spring[offsetAt] + this.outline[offsetAt];
          const offsetY = this.spring[offsetAt + 1] + this.outline[offsetAt + 1];
          const heatIndex =
            offsetX === 0 && offsetY === 0
              ? rowHeat + (quarterCells ? x >> 2 : Math.floor((x * size) / this.width))
              : clamp(Math.floor(((y + offsetY) * size) / this.height), 0, size - 1) * size +
                clamp(Math.floor(((x + offsetX) * size) / this.width), 0, size - 1);
          decay = this.burnDecay[heatIndex];
        }
        if (decay >= 1) continue;
        const authored = Math.round(this.authored[index] * decay);
        const deposited = Math.round(this.deposited[index] * decay);
        if (authored === this.authored[index] && deposited === this.deposited[index]) continue;
        this.authored[index] = authored;
        this.deposited[index] = deposited;
        this.refreshBasePixel(index);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    if (right >= left) this.changed({ left, top, right, bottom });
  }

  mayIntersect(from: Vec2, to: Vec2, radius = 1) {
    const samples = Math.max(
      1,
      Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, radius)),
    );
    for (let sample = 0; sample <= samples; sample++) {
      const fraction = sample / samples;
      const point = { x: mix(from.x, to.x, fraction), y: mix(from.y, to.y, fraction) };
      if (this.densityAt(point) > 0.02) return true;
    }
    return false;
  }

  spray(
    point: Vec2,
    direction: Vec2,
    radius: number,
    amount: number,
    energy = 1,
    color = this.colorAt(point),
  ) {
    if (amount <= 0) return;
    const total = this.splatterRemainder + amount * (9 + (1 - this.material.thickness) * 7);
    const count = Math.min(48, Math.floor(total));
    this.splatterRemainder = total - Math.floor(total);
    for (const drop of liquidSpray(
      point,
      direction,
      radius,
      count,
      energy,
      this.material.thickness,
    )) {
      this.drops.push({
        point: { x: drop.x, y: drop.y },
        radius: Math.max(0.5, drop.radius),
        color,
        opacity: this.material.alpha * drop.opacity,
        angle: Math.atan2(direction.y, direction.x),
        angularity: drop.angularity,
        seed: Math.random(),
        age: 0,
      });
    }
    if (this.drops.length > 1200) {
      const removed = this.drops.length - 1200;
      this.drops.splice(0, removed);
      this.drawnDrops = Math.max(0, this.drawnDrops - removed);
    }
  }

  /** Expand storage without resampling existing geometry or displacement. */
  grow(factor: number) {
    if (factor <= 1) return this.width;
    const oldWidth = this.width;
    const width = Math.ceil((this.width * factor) / 2) * 2,
      height = Math.ceil((this.height * factor) / 2) * 2,
      dx = Math.floor((width - this.width) / 2),
      dy = Math.floor((height - this.height) / 2);
    const copy = <T extends Uint8Array | Uint32Array | Float32Array>(
      source: T,
      stride: number,
      next: T,
    ) => {
      for (let y = 0; y < this.height; y++)
        next.set(
          source.subarray(y * this.width * stride, (y + 1) * this.width * stride),
          ((y + dy) * width + dx) * stride,
        );
      return next;
    };
    this.authored = copy(this.authored, 1, new Uint8Array(width * height));
    this.deposited = copy(this.deposited, 1, new Uint8Array(width * height));
    this.pigment = copy(this.pigment, 4, new Float32Array(width * height * 4));
    this.colorPixels = copy(this.colorPixels, 3, new Uint8Array(width * height * 3));
    if (this.basePixels)
      this.basePixels = copy(this.basePixels, 1, new Uint32Array(width * height));
    this.outline = copy(this.outline, 2, new Float32Array(width * height * 2));
    this.spring = copy(this.spring, 2, new Float32Array(width * height * 2));
    this.velocity = copy(this.velocity, 2, new Float32Array(width * height * 2));
    this.activeCells = new Set(
      [...this.activeCells].map(
        (index) => (Math.floor(index / oldWidth) + dy) * width + (index % oldWidth) + dx,
      ),
    );
    this.outlineCells = new Set(
      [...this.outlineCells].map(
        (index) => (Math.floor(index / oldWidth) + dy) * width + (index % oldWidth) + dx,
      ),
    );
    for (const drop of this.drops) {
      drop.point.x += dx;
      drop.point.y += dy;
    }
    if (this.splatterBounds) {
      this.splatterBounds.left += dx;
      this.splatterBounds.right += dx;
      this.splatterBounds.top += dy;
      this.splatterBounds.bottom += dy;
    }
    if (this.active) {
      this.active.left += dx;
      this.active.right += dx;
      this.active.top += dy;
      this.active.bottom += dy;
    }
    if (this.wetBounds) {
      this.wetBounds.left += dx;
      this.wetBounds.right += dx;
      this.wetBounds.top += dy;
      this.wetBounds.bottom += dy;
    }
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.renderedBounds = null;
    this.changed();
    return width;
  }

  setColor(color: LiquidColor) {
    this.color = [...color] as unknown as LiquidColor;
    this.changed();
  }

  reset() {
    this.authored.fill(0);
    this.deposited.fill(0);
    this.outline.fill(0);
    this.spring.fill(0);
    this.velocity.fill(0);
    this.drops = [];
    this.splatterRemainder = 0;
    this.splatterCanvas = null;
    this.splatterBounds = null;
    this.drawnDrops = 0;
    this.transientDirty = false;
    this.active = null;
    this.activeCells.clear();
    this.outlineCells.clear();
    this.basePixels?.fill(0);
    this.wetBounds = null;
    this.pulled = false;
    this.maxOutline = 0;
    this.changed();
  }

  captureState(): LiquidShapeState {
    const splatterImage = copySplatterCanvas(this.splatterCanvas);
    return {
      width: this.width,
      height: this.height,
      cellSizePx: this.cellSizePx,
      active: this.active ? { ...this.active } : null,
      pulled: this.pulled,
      authored: this.authored.slice(),
      deposited: this.deposited.slice(),
      pigment: this.pigment.slice(),
      colorPixels: this.colorPixels.slice(),
      outline: this.outline.slice(),
      spring: this.spring.slice(),
      velocity: this.velocity.slice(),
      drops: this.drops.map((drop) => ({ ...drop, point: { ...drop.point } })),
      splatterRemainder: this.splatterRemainder,
      splatterBounds: this.splatterBounds ? { ...this.splatterBounds } : null,
      splatterImage,
      drawnDrops: this.drawnDrops,
      color: [...this.color] as unknown as LiquidColor,
      dispose() {
        if (splatterImage) {
          splatterImage.width = 0;
          splatterImage.height = 0;
        }
      },
    };
  }

  restoreState(state: LiquidShapeState) {
    this.width = state.width;
    this.height = state.height;
    this.canvas.width = state.width;
    this.canvas.height = state.height;
    this.cellSizePx = state.cellSizePx;
    this.active = state.active ? { ...state.active } : null;
    this.pulled = state.pulled;
    this.authored = state.authored.slice();
    this.deposited = state.deposited.slice();
    this.pigment = state.pigment.slice();
    this.colorPixels = state.colorPixels.slice();
    this.basePixels =
      littleEndian && !this.appearance.shaded ? new Uint32Array(this.width * this.height) : null;
    this.outline = state.outline.slice();
    this.outlineCells = new Set();
    for (let index = 0; index < this.width * this.height; index++)
      if (this.outline[index * 2] || this.outline[index * 2 + 1]) this.outlineCells.add(index);
    this.maxOutline = this.outline.reduce(
      (maximum, offset) => Math.max(maximum, Math.abs(offset)),
      0,
    );
    this.spring = state.spring.slice();
    this.velocity = state.velocity.slice();
    this.activeCells = new Set();
    if (this.active)
      for (let y: number = this.active.top; y <= this.active.bottom; y++)
        for (let x: number = this.active.left; x <= this.active.right; x++) {
          const index: number = y * this.width + x;
          const at = index * 2;
          if (
            this.spring[at] !== 0 ||
            this.spring[at + 1] !== 0 ||
            this.velocity[at] !== 0 ||
            this.velocity[at + 1] !== 0
          )
            this.activeCells.add(index);
        }
    if (!this.activeCells.size) this.active = null;
    this.drops = state.drops.map((drop) => ({ ...drop, point: { ...drop.point } }));
    this.splatterRemainder = state.splatterRemainder;
    this.splatterCanvas = copySplatterCanvas(state.splatterImage);
    this.splatterBounds = state.splatterBounds ? { ...state.splatterBounds } : null;
    this.drawnDrops = state.splatterImage ? state.drawnDrops : 0;
    this.transientDirty = false;
    this.color = [...state.color] as unknown as LiquidColor;
    this.rebuildBasePixels();
    this.rebuildWetBounds();
    this.renderedBounds = null;
    this.changed();
  }

  dispose() {
    this.listeners.clear();
    this.canvas.remove();
    this.splatterCanvas?.remove();
  }

  private paintUnshaded(image: ImageData, paint: Bounds) {
    const base = this.basePixels!;
    const output = new Uint32Array(image.data.buffer);
    const width = paint.right - paint.left + 1;
    for (let y = paint.top; y <= paint.bottom; y++)
      output.set(
        base.subarray(y * this.width + paint.left, y * this.width + paint.right + 1),
        (y - paint.top) * width,
      );
    let displaced = 0;
    const paintDisplaced = (index: number) => {
      const x = index % this.width;
      const y = Math.floor(index / this.width);
      if (x < paint.left || x > paint.right || y < paint.top || y > paint.bottom) return;
      const at = index * 2;
      const offsetX = this.spring[at] + this.outline[at];
      const offsetY = this.spring[at + 1] + this.outline[at + 1];
      if (offsetX === 0 && offsetY === 0) return;
      displaced++;
      const sourceX = x + 0.5 - offsetX;
      const sourceY = y + 0.5 - offsetY;
      const alpha = this.rawCoverageXY(sourceX, sourceY);
      const outputAt = (y - paint.top) * width + x - paint.left;
      if (alpha <= 0) {
        output[outputAt] = 0;
        return;
      }
      const source =
        clamp(Math.floor(sourceY), 0, this.height - 1) * this.width +
        clamp(Math.floor(sourceX), 0, this.width - 1);
      const color = source * 3;
      output[outputAt] =
        (Math.round(alpha * this.material.alpha * 255) << 24) |
        (this.colorPixels[color + 2] << 16) |
        (this.colorPixels[color + 1] << 8) |
        this.colorPixels[color];
    };
    for (const index of this.outlineCells) paintDisplaced(index);
    for (const index of this.activeCells) if (!this.outlineCells.has(index)) paintDisplaced(index);
    return width * (paint.bottom - paint.top + 1) - displaced;
  }

  private present() {
    if (this.presented !== this.revision) {
      const started = performance.now();
      const surface = this.canvas.getContext('2d')!;
      const expansion =
        this.pulled || this.active ? Math.ceil(this.maxOutline + 8 / this.cellSizePx) + 2 : 2;
      const wet = this.wetBounds;
      const bounds = wet
        ? {
            left: Math.max(0, wet.left - expansion),
            top: Math.max(0, wet.top - expansion),
            right: Math.min(this.width - 1, wet.right + expansion),
            bottom: Math.min(this.height - 1, wet.bottom + expansion),
          }
        : null;
      const previous = this.renderedBounds;
      const dirty = this.fullDirty
        ? previous && bounds
          ? {
              left: Math.min(previous.left, bounds.left),
              top: Math.min(previous.top, bounds.top),
              right: Math.max(previous.right, bounds.right),
              bottom: Math.max(previous.bottom, bounds.bottom),
            }
          : (previous ?? bounds)
        : this.dirtyBounds;
      if (dirty)
        surface.clearRect(
          dirty.left,
          dirty.top,
          dirty.right - dirty.left + 1,
          dirty.bottom - dirty.top + 1,
        );
      const paint =
        bounds && dirty
          ? {
              left: Math.max(0, bounds.left, dirty.left),
              top: Math.max(0, bounds.top, dirty.top),
              right: Math.min(this.width - 1, bounds.right, dirty.right),
              bottom: Math.min(this.height - 1, bounds.bottom, dirty.bottom),
            }
          : null;
      if (paint && paint.right >= paint.left && paint.bottom >= paint.top) {
        const width = paint.right - paint.left + 1;
        const height = paint.bottom - paint.top + 1;
        const image = surface.createImageData(width, height);
        const packedPixels =
          littleEndian && !this.appearance.shaded ? new Uint32Array(image.data.buffer) : null;
        const computeStarted = performance.now();
        let stillPixels = this.basePixels ? this.paintUnshaded(image, paint) : 0;
        if (!this.basePixels)
          for (let y = paint.top; y <= paint.bottom; y++)
            for (let x = paint.left; x <= paint.right; x++) {
              const displacementAt = (y * this.width + x) * 2;
              const displacementX = this.spring[displacementAt] + this.outline[displacementAt];
              const displacementY =
                this.spring[displacementAt + 1] + this.outline[displacementAt + 1];
              const still = displacementX === 0 && displacementY === 0;
              if (still) stillPixels++;
              const at = ((y - paint.top) * width + x - paint.left) * 4;
              if (still && packedPixels) {
                const index = y * this.width + x;
                const alpha = this.alphaAt(index);
                if (!alpha) continue;
                const colorAt = index * 3;
                packedPixels[at / 4] =
                  (Math.round(alpha * this.material.alpha) << 24) |
                  (this.colorPixels[colorAt + 2] << 16) |
                  (this.colorPixels[colorAt + 1] << 8) |
                  this.colorPixels[colorAt];
                continue;
              }
              const sourceX = x + 0.5 - displacementX;
              const sourceY = y + 0.5 - displacementY;
              const alpha = still
                ? this.alphaAt(y * this.width + x) / 255
                : this.rawCoverageXY(sourceX, sourceY);
              if (alpha <= 0) continue;
              const index = still
                ? y * this.width + x
                : clamp(Math.floor(sourceY), 0, this.height - 1) * this.width +
                  clamp(Math.floor(sourceX), 0, this.width - 1);
              if (this.appearance.shaded) {
                const base: LiquidColor = [
                  this.colorPixels[index * 3],
                  this.colorPixels[index * 3 + 1],
                  this.colorPixels[index * 3 + 2],
                ];
                const presented = presentLiquidPixel(
                  this.appearance,
                  base,
                  x,
                  y,
                  this.rawCoverageXY(sourceX + 1, sourceY) -
                    this.rawCoverageXY(sourceX - 1, sourceY),
                  this.rawCoverageXY(sourceX, sourceY + 1) -
                    this.rawCoverageXY(sourceX, sourceY - 1),
                );
                for (let channel = 0; channel < 3; channel++)
                  image.data[at + channel] = presented[channel];
              } else {
                if (packedPixels) {
                  packedPixels[at / 4] =
                    (Math.round(alpha * this.material.alpha * 255) << 24) |
                    (this.colorPixels[index * 3 + 2] << 16) |
                    (this.colorPixels[index * 3 + 1] << 8) |
                    this.colorPixels[index * 3];
                  continue;
                }
                image.data[at] = this.colorPixels[index * 3];
                image.data[at + 1] = this.colorPixels[index * 3 + 1];
                image.data[at + 2] = this.colorPixels[index * 3 + 2];
              }
              image.data[at + 3] = Math.round(alpha * this.material.alpha * 255);
            }
        recordDriveCount('liquid raster pixels', width * height);
        recordDriveCount('liquid still pixels', stillPixels);
        recordDriveTiming('liquid.present.compute', computeStarted);
        const uploadStarted = performance.now();
        surface.putImageData(image, paint.left, paint.top);
        recordDriveTiming('liquid.present.upload', uploadStarted);
      }
      this.renderedBounds = bounds;
      this.fullDirty = false;
      this.dirtyBounds = null;
      this.presented = this.revision;
      recordDriveTiming('liquid.present', started);
    }
  }

  draw(context: CanvasRenderingContext2D) {
    this.present();
    if (this.renderedBounds) {
      const { left, top, right, bottom } = this.renderedBounds;
      const width = right - left + 1;
      const height = bottom - top + 1;
      context.drawImage(this.canvas, left, top, width, height, left, top, width, height);
    }
    this.drawSplatter(context);
  }

  drawSplatter(context: CanvasRenderingContext2D) {
    if (this.drawnDrops < this.drops.length) {
      const added = this.drops.slice(this.drawnDrops);
      const reach = (drop: Droplet) => splatterReach(drop);
      const newBounds = {
        left: Math.floor(Math.min(...added.map((drop) => drop.point.x - reach(drop)))) - 32,
        top: Math.floor(Math.min(...added.map((drop) => drop.point.y - reach(drop)))) - 32,
        right: Math.ceil(Math.max(...added.map((drop) => drop.point.x + reach(drop)))) + 32,
        bottom: Math.ceil(Math.max(...added.map((drop) => drop.point.y + reach(drop)))) + 32,
      };
      const oldBounds = this.splatterBounds;
      const bounds = oldBounds
        ? {
            left: Math.min(oldBounds.left, newBounds.left),
            top: Math.min(oldBounds.top, newBounds.top),
            right: Math.max(oldBounds.right, newBounds.right),
            bottom: Math.max(oldBounds.bottom, newBounds.bottom),
          }
        : newBounds;
      if (
        !this.splatterCanvas ||
        !oldBounds ||
        oldBounds.left !== bounds.left ||
        oldBounds.top !== bounds.top ||
        oldBounds.right !== bounds.right ||
        oldBounds.bottom !== bounds.bottom
      ) {
        const canvas = document.createElement('canvas');
        canvas.width = (bounds.right - bounds.left) * splatterResolution;
        canvas.height = (bounds.bottom - bounds.top) * splatterResolution;
        if (this.splatterCanvas && oldBounds && !this.transientDirty)
          canvas
            .getContext('2d')
            ?.drawImage(
              this.splatterCanvas,
              (oldBounds.left - bounds.left) * splatterResolution,
              (oldBounds.top - bounds.top) * splatterResolution,
            );
        this.splatterCanvas = canvas;
        this.splatterBounds = bounds;
      }
      const surface = this.splatterCanvas.getContext('2d')!;
      if (this.transientDirty) {
        surface.setTransform(1, 0, 0, 1, 0, 0);
        surface.clearRect(0, 0, this.splatterCanvas.width, this.splatterCanvas.height);
        this.transientDirty = false;
      }
      surface.setTransform(
        splatterResolution,
        0,
        0,
        splatterResolution,
        -bounds.left * splatterResolution,
        -bounds.top * splatterResolution,
      );
      for (const drop of added) drawLiquidSplatter(surface, this.kind, drop);
      this.drawnDrops = this.drops.length;
    }
    if (!this.splatterCanvas || !this.splatterBounds) return;
    context.drawImage(
      this.splatterCanvas,
      this.splatterBounds.left,
      this.splatterBounds.top,
      this.splatterBounds.right - this.splatterBounds.left,
      this.splatterBounds.bottom - this.splatterBounds.top,
    );
  }
}
