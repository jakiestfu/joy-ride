import { svgViewportTransform } from '../../rendering/scene/svg-viewport';
import { v, type Vec2 } from '../../vehicle/simulation';
import { hitLetter } from './letter-motion';
import type { Glyph, TextFragment, TextRun } from './artwork-types';
import { shardPath } from './artwork-shard';

export function measureFragments(run: TextRun, glyph: Glyph) {
  if (glyph.burnFinished) return;
  const ink = glyph.ink;
  if (ink.width <= 0 || ink.height <= 0) return;
  const old = glyph.fragments;
  if (
    glyph.bitmap &&
    old &&
    old.length &&
    Math.abs(glyph.bitmap.width / 2 - ink.width) < 2 &&
    Math.abs(glyph.bitmap.height / 2 - ink.height) < 2 &&
    glyph.bitmapColor === run.color &&
    glyph.bitmapFont === run.font
  ) {
    const dx = ink.x - (glyph.fragmentOrigin?.x ?? ink.x);
    const dy = ink.y - (glyph.fragmentOrigin?.y ?? ink.y);
    for (const piece of old) {
      piece.base.x += dx;
      piece.base.y += dy;
      piece.ink.x += dx;
      piece.ink.y += dy;
    }
    glyph.fragmentOrigin = v(ink.x, ink.y);
    return;
  }
  const scale = 2;
  const bitmap = document.createElement('canvas');
  bitmap.width = Math.max(1, Math.ceil(ink.width * scale));
  bitmap.height = Math.max(1, Math.ceil(ink.height * scale));
  const context = bitmap.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  context.save();
  context.scale(scale, scale);
  if (run.graphic && 'viewBox' in run.graphic) {
    const box = run.graphic.viewBox.baseVal;
    if (box.width > 0 && box.height > 0) {
      const viewport = svgViewportTransform(
        box,
        ink.width,
        ink.height,
        run.graphic.preserveAspectRatio?.baseVal,
      );
      context.translate(viewport.x, viewport.y);
      context.scale(viewport.scaleX, viewport.scaleY);
      for (const path of run.graphic.querySelectorAll('path[d]')) {
        const style = getComputedStyle(path);
        context.fillStyle = style.fill === 'currentcolor' ? run.color : style.fill;
        context.fill(
          new Path2D(path.getAttribute('d')!),
          style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
        );
      }
    }
  } else if (run.graphic) {
    context.drawImage(run.graphic, 0, 0, ink.width, ink.height);
  } else {
    context.font = run.font;
    context.fillStyle = run.color;
    context.textBaseline = 'alphabetic';
    context.fillText(
      glyph.character,
      glyph.base.x - ink.x,
      glyph.base.y + glyph.base.height / 2 + run.baseline - ink.y,
    );
  }
  context.restore();
  // Cross-origin images can be drawn but their pixels cannot be read. In that
  // case, break the visible rectangular image into pieces with an opaque mask.
  let pixels: Uint8ClampedArray | null = null;
  try {
    pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  } catch (error) {
    if (!(run.graphic && !('viewBox' in run.graphic))) throw error;
  }
  const tile = Math.max(7, Math.min(15, Math.round(ink.height * 0.18) || 10));
  const pieces: TextFragment[] = [];
  const previousPieces = new Map(
    old?.map((piece) => [`${piece.source.x}:${piece.source.y}`, piece] as const),
  );
  for (let y = 0; y < ink.height; y += tile)
    for (let x = 0; x < ink.width; x += tile) {
      const width = Math.min(tile, ink.width - x);
      const height = Math.min(tile, ink.height - y);
      let painted = false;
      for (
        let py = Math.floor(y * scale);
        py < Math.min(bitmap.height, (y + height) * scale) && !painted;
        py++
      )
        for (let px = Math.floor(x * scale); px < Math.min(bitmap.width, (x + width) * scale); px++)
          if (!pixels || pixels[(py * bitmap.width + px) * 4 + 3] > 0) {
            painted = true;
            break;
          }
      if (!painted) continue;
      const base = { x: ink.x + x, y: ink.y + y, width, height };
      const prior = previousPieces.get(`${x}:${y}`);
      const pixelWidth = Math.max(1, Math.ceil(width * scale));
      const pixelHeight = Math.max(1, Math.ceil(height * scale));
      const fireAlpha = new Uint8Array(pixelWidth * pixelHeight);
      for (let py = 0; py < pixelHeight; py++)
        for (let px = 0; px < pixelWidth; px++) {
          const sourceX = Math.floor(x * scale) + px;
          const sourceY = Math.floor(y * scale) + py;
          if (sourceX < bitmap.width && sourceY < bitmap.height)
            fireAlpha[py * pixelWidth + px] = pixels
              ? pixels[(sourceY * bitmap.width + sourceX) * 4 + 3]
              : 255;
        }
      pieces.push({
        base,
        ink: { ...base },
        source: { x, y, width, height },
        fireAlpha,
        destroyed: prior?.destroyed,
        burnAmount: prior?.burnAmount,
        burnFinished: prior?.burnFinished,
        damage: prior?.damage,
        bitmap: prior?.bitmap,
        offset: prior?.offset ?? v(),
        velocity: prior?.velocity ?? v(),
        angle: prior?.angle ?? 0,
        spin: prior?.spin ?? 0,
        detached: prior?.detached ?? false,
        impactCooldown: prior?.impactCooldown ?? 0,
      });
    }
  glyph.bitmap = bitmap;
  const intactBitmap = document.createElement('canvas');
  intactBitmap.width = bitmap.width;
  intactBitmap.height = bitmap.height;
  intactBitmap.getContext('2d')?.drawImage(bitmap, 0, 0);
  const intactContext = intactBitmap.getContext('2d');
  for (const piece of pieces)
    if (piece.detached) {
      const source = piece.source;
      const x = Math.floor(source.x * scale);
      const y = Math.floor(source.y * scale);
      intactContext?.clearRect(
        x,
        y,
        Math.ceil((source.x + source.width) * scale) - x,
        Math.ceil((source.y + source.height) * scale) - y,
      );
    }
  glyph.intactBitmap = intactBitmap;
  glyph.fireMaskDirty = true;
  glyph.fragments = pieces;
  glyph.fragmentOrigin = v(ink.x, ink.y);
  glyph.bitmapColor = run.color;
  glyph.bitmapFont = run.font;
}

export function strikeFragment(
  glyph: Glyph,
  piece: TextFragment,
  velocity: Vec2,
  outward: Vec2,
  spin: number,
) {
  if (!piece.detached) {
    const source = piece.source;
    const x = Math.floor(source.x * 2);
    const y = Math.floor(source.y * 2);
    if (glyph.bitmap) {
      const image = document.createElement('canvas');
      image.width = Math.max(1, Math.ceil(source.width * 2));
      image.height = Math.max(1, Math.ceil(source.height * 2));
      const context = image.getContext('2d');
      context?.drawImage(
        glyph.bitmap,
        x,
        y,
        image.width,
        image.height,
        0,
        0,
        image.width,
        image.height,
      );
      if (context) {
        context.save();
        context.globalCompositeOperation = 'destination-in';
        context.scale(2, 2);
        context.fill(shardPath(piece));
        context.restore();
      }
      piece.bitmap = image;
    }
    glyph.intactBitmap
      ?.getContext('2d')
      ?.clearRect(
        x,
        y,
        Math.ceil((source.x + source.width) * 2) - x,
        Math.ceil((source.y + source.height) * 2) - y,
      );
    glyph.fireMaskDirty = true;
  }
  hitLetter(piece, velocity, outward, spin);
}

/** Chisel both the visible tile and its fire mask at the projectile contact. */
export function carveInk(glyph: Glyph, piece: TextFragment, point: Vec2, radius: number): boolean {
  const center = v(
    piece.base.x + piece.base.width / 2 + (piece.detached ? piece.offset.x : 0),
    piece.base.y + piece.base.height / 2 + (piece.detached ? piece.offset.y : 0),
  );
  const dx = point.x - center.x,
    dy = point.y - center.y;
  const cosine = Math.cos(piece.detached ? piece.angle : 0);
  const sine = Math.sin(piece.detached ? piece.angle : 0);
  let localX = piece.source.x + piece.source.width / 2 + dx * cosine + dy * sine;
  let localY = piece.source.y + piece.source.height / 2 - dx * sine + dy * cosine;
  if (piece.fireAlpha) {
    const pixelWidth = Math.max(1, Math.ceil(piece.source.width * 2));
    const pixelHeight = Math.max(1, Math.ceil(piece.source.height * 2));
    let nearest = Infinity,
      nearestX = 0,
      nearestY = 0;
    for (let py = 0; py < pixelHeight; py += 2)
      for (let px = 0; px < pixelWidth; px += 2) {
        if (piece.fireAlpha[py * pixelWidth + px] < 64) continue;
        const distance =
          (piece.source.x + px / 2 - localX) ** 2 + (piece.source.y + py / 2 - localY) ** 2;
        if (distance < nearest) {
          nearest = distance;
          nearestX = px;
          nearestY = py;
        }
      }
    if (Number.isFinite(nearest)) {
      localX = piece.source.x + nearestX / 2;
      localY = piece.source.y + nearestY / 2;
    }
    for (let py = 0; py < pixelHeight; py++)
      for (let px = 0; px < pixelWidth; px++)
        if (
          (piece.source.x + px / 2 - localX) ** 2 + (piece.source.y + py / 2 - localY) ** 2 <=
          radius * radius
        )
          piece.fireAlpha[py * pixelWidth + px] = 0;
    piece.fireRevision = (piece.fireRevision ?? 0) + 1;
  }
  const targets =
    piece.detached && piece.bitmap ? [piece.bitmap] : [glyph.bitmap, glyph.intactBitmap];
  for (const bitmap of targets) {
    const context = bitmap?.getContext('2d');
    if (!context) continue;
    const x = piece.detached && piece.bitmap ? localX - piece.source.x : localX;
    const y = piece.detached && piece.bitmap ? localY - piece.source.y : localY;
    context.save();
    context.setTransform?.(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'destination-out';
    context.beginPath();
    context.arc(x * 2, y * 2, Math.max(1.5, radius * 2), 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
  if (!piece.detached) glyph.fireMaskDirty = true;
  else if (piece.bitmap && !piece.fireAlpha) piece.fireRevision = (piece.fireRevision ?? 0) + 1;
  piece.damage = (piece.damage ?? 0) + 0.27 + radius * 0.028;
  if ((!piece.fireAlpha && piece.damage >= 1) || piece.fireAlpha?.every((alpha) => alpha < 32)) {
    piece.destroyed = true;
    piece.fireAlpha = undefined;
    piece.bitmap = undefined;
    return true;
  }
  return false;
}

export function blastInk(glyph: Glyph, center: Vec2, radius: number): TextFragment[] {
  const destroyed: TextFragment[] = [];
  const seed = center.x * 0.07 + center.y * 0.11;
  const edge = (angle: number) =>
    radius * (0.84 + 0.1 * Math.sin(angle * 7 + seed) + 0.06 * Math.sin(angle * 17 - seed * 1.7));
  for (const bitmap of [glyph.bitmap, glyph.intactBitmap]) {
    const context = bitmap?.getContext('2d');
    if (!context) continue;
    context.save();
    context.setTransform?.(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'destination-out';
    context.beginPath();
    for (let i = 0; i < 64; i++) {
      const angle = (i * Math.PI * 2) / 64;
      const reach = edge(angle);
      const x = (center.x + Math.cos(angle) * reach - glyph.ink.x) * 2;
      const y = (center.y + Math.sin(angle) * reach - glyph.ink.y) * 2;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
    context.fill();
    context.restore();
  }
  glyph.fireMaskDirty = true;
  // The noisy edge always lies between 0.68 and 1.0 radii. Pieces beyond the outer
  // radius are untouched, and only pixels between the two need the angular edge.
  const outer = radius * radius;
  const inner = (radius * 0.68) ** 2;
  for (const piece of glyph.fragments ?? []) {
    if (piece.detached || piece.destroyed || !piece.fireAlpha) continue;
    const { base } = piece;
    const nearX = Math.max(base.x - center.x, 0, center.x - base.x - base.width);
    const nearY = Math.max(base.y - center.y, 0, center.y - base.y - base.height);
    if (nearX * nearX + nearY * nearY >= outer) continue;
    const width = Math.max(1, Math.ceil(piece.source.width * 2));
    let remaining = 0;
    for (let i = 0; i < piece.fireAlpha.length; i++) {
      if (piece.fireAlpha[i] < 32) continue;
      const dx = base.x + (i % width) / 2 - center.x;
      const dy = base.y + Math.floor(i / width) / 2 - center.y;
      const distance = dx * dx + dy * dy;
      if (distance < inner || (distance < outer && Math.sqrt(distance) < edge(Math.atan2(dy, dx))))
        piece.fireAlpha[i] = 0;
      else remaining++;
    }
    piece.fireRevision = (piece.fireRevision ?? 0) + 1;
    if (remaining === 0) {
      piece.destroyed = true;
      piece.fireAlpha = undefined;
      piece.bitmap = undefined;
      destroyed.push(piece);
    }
  }
  return destroyed;
}

export function glyphFragments(glyph: Glyph): TextFragment[] {
  return glyph.fragments?.length ? glyph.fragments : [glyph as unknown as TextFragment];
}
