import type { DebrisParticle } from '../../effects/debris';
import { paperVertex, type PaperVertex } from './debris-paper';

type Viewport = { x: number; y: number; width: number; height: number };
type Point = readonly [number, number];
const hash = (seed: number, salt: number) => {
  // Sixteen visual cut/fold variants per kind; physical seed/wind remain fully independent.
  let value = Math.imul(((seed | 0) & 15) ^ Math.imul(salt + 17, 374761393), 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
};
const colors = new Map<string, readonly number[]>();
const shades = new Map<string, string>();
function rgb(color: string) {
  const cached = colors.get(color);
  if (cached) return cached;
  const hex = color.replace(/^#/, '');
  const full = /^[\da-f]{3}$/i.test(hex) ? [...hex].map((digit) => digit + digit).join('') : hex;
  const channels = /^[\da-f]{6}$/i.test(full)
    ? [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16))
    : (color
        .match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
        ?.slice(1, 4)
        .map(Number) ?? [195, 190, 174]);
  if (colors.size >= 128) colors.delete(colors.keys().next().value!);
  colors.set(color, channels);
  return channels;
}
function shade(color: string, shift: number) {
  const amount = Math.round(shift),
    key = `${color}:${amount}`;
  const existing = shades.get(key);
  if (existing) return existing;
  const result = `rgb(${rgb(color)
    .map((channel) => Math.max(0, Math.min(255, channel + amount)))
    .join(' ')})`;
  if (shades.size >= 512) shades.delete(shades.keys().next().value!);
  shades.set(key, result);
  return result;
}

function polygon(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

function shadow(ctx: CanvasRenderingContext2D, p: DebrisParticle, dark: boolean) {
  const elevation = Math.max(0, p.z);
  const spread = 1 + Math.min(0.65, elevation / 90);
  ctx.save();
  ctx.translate(p.x + elevation * 0.13, p.y + elevation * 0.1);
  ctx.rotate(p.angle);
  ctx.fillStyle = '#000';
  ctx.globalAlpha = (p.opacity * (dark ? 0.12 : 0.15)) / (1 + elevation / 26);
  ctx.beginPath();
  ctx.ellipse(0, 0, p.size * 0.46 * spread, p.size * 0.27 * spread, 0, 0, Math.PI * 2);
  ctx.fill();
  // A small contact core disappears as soon as the sheet leaves the ground.
  if (elevation < 5) {
    ctx.globalAlpha *= (1 - elevation / 5) * 0.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size * 0.36, p.size * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paper(ctx: CanvasRenderingContext2D, p: DebrisParticle) {
  const columns = 8,
    rows = 2;
  const vertices: PaperVertex[][] = [];
  for (let row = 0; row <= rows; row++) {
    vertices.push(
      Array.from({ length: columns + 1 }, (_, col) =>
        paperVertex(p, col / columns - 0.5, row / rows - 0.5),
      ),
    );
  }
  // Either face can land; lift the curved mesh just enough to keep its lowest edge on the floor.
  const contact = p.z < 0.5 ? Math.max(0, -Math.min(...vertices.flat().map((v) => v.z))) : 0;
  const project = (v: PaperVertex): Point => [v.x, v.y - (v.z + contact) * 0.48];
  const patches = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const a = vertices[row][col],
        b = vertices[row][col + 1];
      const c = vertices[row + 1][col + 1],
        d = vertices[row + 1][col];
      const ux = b.x - a.x,
        uy = b.y - a.y,
        uz = b.z - a.z;
      const vx = d.x - a.x,
        vy = d.y - a.y,
        vz = d.z - a.z;
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const length = Math.max(0.001, Math.hypot(nx, ny, nz));
      const front = nz + ny * 0.48 > 0;
      const light = (nx * -0.35 + ny * -0.45 + Math.abs(nz) * 0.7) / length;
      patches.push({ a, b, c, d, col, row, front, light, depth: (a.z + b.z + c.z + d.z) / 4 });
    }
  }
  patches.sort((a, b) => a.depth - b.depth);
  for (const patch of patches) {
    const { a, b, c, d, front, light, row, col } = patch;
    polygon(ctx, [project(a), project(b), project(c), project(d)]);
    ctx.fillStyle = shade(p.color, (front ? 0 : -32) + (light - 0.7) * 45);
    ctx.fill();
    if (front && col > 0 && col < (row === 0 ? 6 : 8) && row < 3) {
      ctx.strokeStyle = shade(p.color, -100);
      ctx.lineWidth = p.size * (row === 0 ? 0.027 : 0.013);
      const left = project({ x: (a.x + d.x) * 0.5, y: (a.y + d.y) * 0.5, z: (a.z + d.z) * 0.5 });
      const right = project({ x: (b.x + c.x) * 0.5, y: (b.y + c.y) * 0.5, z: (b.z + c.z) * 0.5 });
      ctx.beginPath();
      ctx.moveTo(...left);
      ctx.lineTo(...right);
      ctx.stroke();
      if (row > 0) {
        const l = project({
          x: a.x * 0.2 + d.x * 0.8,
          y: a.y * 0.2 + d.y * 0.8,
          z: a.z * 0.2 + d.z * 0.8,
        });
        const r = project({
          x: b.x * 0.2 + c.x * 0.8,
          y: b.y * 0.2 + c.y * 0.8,
          z: b.z * 0.2 + c.z * 0.8,
        });
        ctx.beginPath();
        ctx.moveTo(...l);
        ctx.lineTo(...r);
        ctx.stroke();
      }
    }
  }
}

function leaf(ctx: CanvasRenderingContext2D, p: DebrisParticle) {
  const w = p.size,
    h = p.size * (0.35 + hash(p.seed, 61) * 0.2);
  const facing = Math.cos(p.tilt);
  ctx.scale(1, Math.abs(facing) < 0.08 ? 0.08 : facing);
  ctx.beginPath();
  ctx.moveTo(-w * 0.48, 0);
  ctx.bezierCurveTo(-w * 0.15, -h * 0.7, w * 0.18, -h * 0.6, w * 0.5, -h * 0.08);
  ctx.bezierCurveTo(w * 0.12, h * 0.65, -w * 0.25, h * 0.45, -w * 0.48, 0);
  ctx.fillStyle = shade(p.color, facing < 0 ? 14 : 0);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-w * 0.48, 0);
  ctx.bezierCurveTo(-w * 0.15, -h * 0.7, w * 0.18, -h * 0.6, w * 0.5, -h * 0.08);
  ctx.quadraticCurveTo(0, -h * p.fold * 0.2, -w * 0.48, 0);
  ctx.fillStyle = shade(p.color, -13 - p.fold * 9);
  ctx.fill();
  ctx.strokeStyle = shade(p.color, -35);
  ctx.lineWidth = 0.45;
  ctx.globalAlpha *= 0.55;
  ctx.beginPath();
  ctx.moveTo(-w * 0.63, h * 0.08);
  ctx.quadraticCurveTo(-w * 0.08, -h * p.fold * 0.2, w * 0.46, -h * 0.07);
  ctx.stroke();
  if (w > 10) {
    ctx.lineWidth = 0.3;
    for (const x of [-0.18, 0.08]) {
      ctx.beginPath();
      ctx.moveTo(w * x, 0);
      ctx.lineTo(w * (x + 0.1), -h * 0.3);
      ctx.moveTo(w * x, 0);
      ctx.lineTo(w * (x - 0.03), h * 0.28);
      ctx.stroke();
    }
  }
}

type Sprite = {
  canvas: HTMLCanvasElement | OffscreenCanvas | ImageBitmap;
  extent: number;
  bytes: number;
  used: number;
};
const sprites = new Map<string, Sprite>();
let spriteBytes = 0,
  spriteFrame = 0;
export const debrisPainterMemory = () => ({
  sprites: sprites.size,
  bytes: spriteBytes,
});
function paintBody(ctx: CanvasRenderingContext2D, p: DebrisParticle) {
  if (p.kind === 'paper') paper(ctx, p);
  else if (p.kind === 'leaf') leaf(ctx, p);
}
function spriteCanvas(size: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size);
  if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null;
  const canvas = document.createElement('canvas');
  if (!(canvas instanceof HTMLCanvasElement) || !canvas.getContext) return null;
  canvas.width = canvas.height = size;
  return canvas;
}
function settledBody(ctx: CanvasRenderingContext2D, p: DebrisParticle, ratio: number): boolean {
  if (p.z > 0.1 || Math.abs(p.vz) > 0.1 || Math.hypot(p.vx, p.vy) > 0.75) return false;
  if (
    p.kind === 'paper' &&
    Math.abs(p.curlVelocityX) + Math.abs(p.curlVelocityY) + Math.abs(p.twistVelocity) > 0.03
  )
    return false;
  const size = Math.max(4, Math.round(p.size / 4) * 4);
  const fold = Math.round(p.fold * 5) / 5;
  const phase = Math.cos(p.tilt) < 0 ? 4 : 0;
  const tilt = (phase * Math.PI) / 4;
  if (Math.abs(Math.sin(p.tilt)) > 0.015) return false;
  const curlX = Math.round(p.curlX * 4) / 4;
  const curlY = Math.round(p.curlY * 4) / 4;
  const twist = Math.round(p.twist * 4) / 4;
  const key = `${curlX}:${curlY}:${twist}:${p.kind}:${p.seed & 15}:${p.color}:${size}:${fold}:${phase}:${ratio}`;
  let sprite = sprites.get(key);
  const canonical = { ...p, size, fold, tilt, curlX, curlY, twist, opacity: 1 };
  if (!sprite) {
    const extent = size * 1.4 + 4;
    const pixels = Math.ceil(extent * ratio);
    const bytes = pixels * pixels * 4;
    if (sprites.size >= 128 || spriteBytes + bytes > 8 * 1024 * 1024) {
      // Keep the current visible working set; do not churn 128 canvases on every frame of a big scene.
      for (const [oldKey, old] of sprites) {
        if (spriteFrame - old.used < 120) continue;
        sprites.delete(oldKey);
        if ('close' in old.canvas) old.canvas.close();
        spriteBytes -= old.bytes;
        if (sprites.size < 128 && spriteBytes + bytes <= 8 * 1024 * 1024) break;
      }
    }
    if (sprites.size < 128 && spriteBytes + bytes <= 8 * 1024 * 1024) {
      const canvas = spriteCanvas(pixels);
      const material = canvas?.getContext('2d') as CanvasRenderingContext2D | null;
      if (canvas && material) {
        material.scale(ratio, ratio);
        material.translate(extent / 2, extent / 2);
        paintBody(material, canonical);
        const source = 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : canvas;
        sprite = { canvas: source, extent, bytes, used: spriteFrame };
        sprites.set(key, sprite);
        spriteBytes += bytes;
      }
    }
  }
  ctx.scale(p.size / size, p.size / size);
  if (sprite) {
    sprite.used = spriteFrame;
    ctx.drawImage(
      sprite.canvas,
      -sprite.extent / 2,
      -sprite.extent / 2,
      sprite.extent,
      sprite.extent,
    );
  } else {
    // Pure Canvas/Node hosts without a canvas factory get the identical procedural resting geometry.
    ctx.save();
    paintBody(ctx, canonical);
    ctx.restore();
  }
  return true;
}

/** Top-down procedural litter, with detached shadows and projected front/back/fold facets. */
export function drawDebris(
  ctx: CanvasRenderingContext2D,
  particles: readonly DebrisParticle[],
  viewport: Viewport,
  dark: boolean,
  layer: 'ground' | 'air' = 'ground',
) {
  if (layer === 'ground') spriteFrame++;
  const transform = ctx.getTransform();
  const ratio = Math.min(8, Math.max(1, Math.ceil(Math.hypot(transform.a, transform.b))));
  const right = viewport.x + viewport.width,
    bottom = viewport.y + viewport.height;
  for (const p of particles) {
    if (p.opacity <= 0) continue;
    const margin = p.size + Math.max(0, p.z) * 0.35;
    if (
      p.x + margin < viewport.x ||
      p.x - margin > right ||
      p.y + margin < viewport.y ||
      p.y - margin > bottom
    )
      continue;
    if (layer === 'ground') shadow(ctx, p, dark);
    if ((layer === 'ground') !== p.z < 4) continue;
    ctx.save();
    ctx.translate(p.x, p.y - Math.max(0, p.z) * 0.22);
    ctx.rotate(p.angle);
    ctx.globalAlpha = p.opacity;
    if (!settledBody(ctx, p, ratio)) paintBody(ctx, p);
    ctx.restore();
  }
}
