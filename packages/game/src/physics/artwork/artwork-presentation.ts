import type { Vec2 } from '../../vehicle/simulation';
import { letterMayOverlap } from './letter-motion';
import { burnOpacity } from '../combustion/burn-opacity';
import { flamethrowerDefaults } from '../../vehicle/presets';
import type { BurnSpriteCache } from '../combustion/burn-sprite-cache';
import type { Rect, TextRun } from './artwork-types';
import { shardPath } from './artwork-shard';
import { recordDriveCount } from '../../rendering/performance';
import type { Glyph } from './artwork-types';
import { layeredGlyph, type AttachedTextLayers } from './attached-text-layers';
import type { FragmentAtlas } from './fragment-atlas';

/** Native layout and rasterization are exact while a run has not been touched. */
function needsCanvasText(run: TextRun): boolean {
  if (run.kind === 'pushable')
    return run.glyphs.some(
      (glyph) =>
        glyph.detached || glyph.offset.x !== 0 || glyph.offset.y !== 0 || glyph.angle !== 0,
    );
  return run.glyphs.some(
    (glyph) =>
      glyph.burnFinished ||
      (glyph.burnAmount ?? 0) > 0 ||
      glyph.fireAge !== undefined ||
      glyph.fragments?.some(
        (piece) =>
          piece.detached ||
          piece.destroyed ||
          piece.burnFinished ||
          (piece.burnAmount ?? 0) > 0 ||
          (piece.damage ?? 0) > 0,
      ),
  );
}

function presentText(run: TextRun, canvas: boolean) {
  if (run.canvasText === canvas) return;
  run.canvasText = canvas;
  run.wrapper.style.color = canvas ? 'transparent' : '';
  run.wrapper.style.webkitTextFillColor = canvas ? 'transparent' : '';
}

type ArtworkPresentation = {
  runs: readonly TextRun[];
  layout: (run: TextRun) => Rect | undefined;
  burnSprites: BurnSpriteCache;
  textLayers: AttachedTextLayers;
  fragmentAtlas: FragmentAtlas;
  fade: number;
};

const pushableSprites = new Map<string, HTMLCanvasElement>();

/** Rasterize a moving letter once; rotating its bitmap avoids per-frame font raster work. */
function pushableSprite(glyph: Glyph, run: TextRun, color: string) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pad = Math.max(4, Math.ceil(glyph.base.height * 0.4));
  const width = glyph.base.width + pad * 2;
  const height = glyph.base.height + pad * 2;
  const key = [
    glyph.character,
    run.font,
    color,
    run.letterSpacing,
    run.baseline,
    glyph.base.width,
    glyph.base.height,
    ratio,
  ].join('|');
  let sprite = pushableSprites.get(key);
  if (!sprite) {
    if (pushableSprites.size >= 512) pushableSprites.clear();
    sprite = document.createElement('canvas');
    sprite.width = Math.max(1, Math.ceil(width * ratio));
    sprite.height = Math.max(1, Math.ceil(height * ratio));
    const context = sprite.getContext('2d');
    if (context) {
      context.scale(ratio, ratio);
      context.font = run.font;
      context.fillStyle = color;
      context.textAlign = 'left';
      context.textBaseline = 'alphabetic';
      if ('letterSpacing' in context) context.letterSpacing = run.letterSpacing;
      context.fillText(glyph.character, pad, pad + glyph.base.height / 2 + run.baseline);
    }
    pushableSprites.set(key, sprite);
    recordDriveCount('pushable sprite builds');
  }
  return { sprite, width, height, pad };
}

export function drawArtwork(
  ctx: CanvasRenderingContext2D,
  scroll: Vec2,
  viewport: { width: number; height: number },
  presentation: ArtworkPresentation,
) {
  const { runs, layout: layoutFor, burnSprites, textLayers, fragmentAtlas, fade } = presentation;
  ctx.save();
  textLayers.beginFrame(ctx);
  const visible: Rect = {
    x: scroll.x - 20,
    y: scroll.y - 20,
    width: viewport.width + 40,
    height: viewport.height + 40,
  };
  fragmentAtlas.beginFrame();
  for (const run of runs) {
    if (run.kind !== 'destructible') continue;
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished || !glyph.bitmap) continue;
      for (const piece of glyph.fragments ?? []) {
        if (!piece.detached || piece.destroyed || piece.burnFinished || !piece.bitmap) continue;
        if (!letterMayOverlap(piece, visible)) continue;
        const burn = piece.burnAmount ?? 0;
        fragmentAtlas.prepare(piece, burn ? 1 - 0.97 * Math.min(1, burn / 0.7) : 1, run.color);
      }
    }
  }
  // Minimal recording contexts without matrix access use the save/restore path.
  const base = ctx.getTransform?.();
  const baseAlpha = ctx.globalAlpha;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const run of runs) {
    if (!run.graphic) {
      const canvasText = needsCanvasText(run);
      presentText(run, canvasText);
      if (!canvasText) continue;
    }
    const layout = layoutFor(run);
    if (
      layout &&
      (layout.x + layout.width < scroll.x - 20 ||
        layout.x > scroll.x + viewport.width + 20 ||
        layout.y + layout.height < scroll.y - 20 ||
        layout.y > scroll.y + viewport.height + 20) &&
      !run.glyphs.some(
        (glyph) => glyph.detached || glyph.fragments?.some((piece) => piece.detached),
      )
    )
      continue;
    let layered = false;
    if (run.kind === 'pushable') {
      const color = getComputedStyle(run.wrapper.parentElement ?? run.wrapper).color || run.color;
      ctx.font = run.font;
      ctx.fillStyle = color;
      if ('letterSpacing' in ctx) ctx.letterSpacing = run.letterSpacing;
      layered = textLayers.draw(ctx, run, color, scroll);
    }
    for (const glyph of run.glyphs) {
      if (run.kind === 'destructible') {
        if (glyph.burnFinished || !glyph.bitmap) continue;
        const attached =
          (glyph.fragments ?? []).some(
            (piece) => !piece.detached && !piece.destroyed && !piece.burnFinished,
          ) ||
          Boolean(
            run.graphic &&
            glyph.fireAge !== undefined &&
            glyph.fireAge < (glyph.fireTotalSeconds ?? 0),
          );
        if (attached && glyph.intactBitmap) {
          const ink = glyph.ink;
          if (
            ink.x + ink.width >= scroll.x - 20 &&
            ink.x <= scroll.x + viewport.width + 20 &&
            ink.y + ink.height >= scroll.y - 20 &&
            ink.y <= scroll.y + viewport.height + 20
          ) {
            const burn = glyph.burnAmount ?? 0;
            ctx.save();
            if (!run.graphic) ctx.globalAlpha *= burnOpacity(burn);
            const image =
              run.graphic && glyph.fireAge !== undefined && glyph.fireOrigin
                ? burnSprites.getRadialBurn(
                    glyph.intactBitmap,
                    {
                      originX:
                        ((glyph.fireOrigin.x - ink.x) * glyph.intactBitmap.width) / ink.width,
                      originY:
                        ((glyph.fireOrigin.y - ink.y) * glyph.intactBitmap.height) / ink.height,
                      farthest: Math.hypot(glyph.intactBitmap.width, glyph.intactBitmap.height),
                      age: glyph.fireAge,
                      spreadSeconds: glyph.fireSpreadSeconds ?? 0,
                      burnSeconds: glyph.fireBurnSeconds ?? flamethrowerDefaults.burnSeconds,
                    },
                    glyph.fireMaskRevision ?? 0,
                  )
                : burn
                  ? burnSprites.get(
                      glyph.intactBitmap,
                      1 - 0.97 * Math.min(1, burn / 0.7),
                      run.color,
                      glyph.fireMaskRevision ?? 0,
                      glyph.fireMaskDirty,
                    )
                  : glyph.intactBitmap;
            ctx.drawImage(image, ink.x - scroll.x, ink.y - scroll.y, ink.width, ink.height);
            ctx.restore();
          }
        }
        // Loose pieces with their own bitmap draw with one composed transform and
        // alpha instead of a save/translate/rotate/translate/restore sequence each.
        let composed = false;
        for (const piece of glyph.fragments ?? []) {
          if (!piece.detached || piece.destroyed || piece.burnFinished) continue;
          if (!letterMayOverlap(piece, visible)) continue;
          const burn = piece.burnAmount ?? 0;
          const opacity = burnOpacity(burn);
          const brightness = 1 - 0.97 * Math.min(1, burn / 0.7);
          if (piece.bitmap && base) {
            const cosine = Math.cos(piece.angle);
            const sine = Math.sin(piece.angle);
            const halfWidth = piece.base.width / 2;
            const halfHeight = piece.base.height / 2;
            const x = piece.base.x + piece.offset.x - scroll.x + halfWidth;
            const y = piece.base.y + piece.offset.y - scroll.y + halfHeight;
            const e = x - halfWidth * cosine + halfHeight * sine;
            const f = y - halfWidth * sine - halfHeight * cosine;
            ctx.setTransform(
              base.a * cosine + base.c * sine,
              base.b * cosine + base.d * sine,
              base.c * cosine - base.a * sine,
              base.d * cosine - base.b * sine,
              base.a * e + base.c * f + base.e,
              base.b * e + base.d * f + base.f,
            );
            ctx.globalAlpha = baseAlpha * opacity * fade;
            composed = true;
            if (fragmentAtlas.draw(ctx, piece)) continue;
            const image = burn
              ? burnSprites.get(piece.bitmap, brightness, run.color, piece.fireRevision ?? 0)
              : piece.bitmap;
            ctx.drawImage(image, 0, 0, piece.source.width, piece.source.height);
            continue;
          }
          const spriteSource = glyph.bitmap;
          const image =
            burn && spriteSource
              ? burnSprites.get(
                  spriteSource,
                  brightness,
                  run.color,
                  glyph.fireMaskRevision ?? 0,
                  glyph.fireMaskDirty,
                )
              : spriteSource;
          if (composed && base) {
            ctx.setTransform(base);
            ctx.globalAlpha = baseAlpha;
            composed = false;
          }
          ctx.save();
          ctx.globalAlpha *= opacity * fade;
          ctx.translate(
            piece.base.x + piece.offset.x - scroll.x + piece.base.width / 2,
            piece.base.y + piece.offset.y - scroll.y + piece.base.height / 2,
          );
          ctx.rotate(piece.angle);
          ctx.translate(-piece.base.width / 2, -piece.base.height / 2);
          ctx.clip(shardPath(piece));
          const source = piece.source;
          ctx.drawImage(
            image ?? glyph.bitmap,
            source.x * 2,
            source.y * 2,
            source.width * 2,
            source.height * 2,
            0,
            0,
            source.width,
            source.height,
          );
          ctx.restore();
        }
        if (composed && base) {
          ctx.setTransform(base);
          ctx.globalAlpha = baseAlpha;
        }
        continue;
      }
      if (glyph.base.width <= 0 || glyph.base.height <= 0) continue;
      const x = glyph.base.x + glyph.offset.x - scroll.x;
      const y = glyph.base.y + glyph.offset.y - scroll.y;
      if (
        x + glyph.base.width < -40 ||
        x > viewport.width + 40 ||
        y + glyph.base.height < -40 ||
        y > viewport.height + 40
      )
        continue;
      if (glyph.detached) {
        ctx.save();
        ctx.globalAlpha *= fade;
        ctx.translate(x + glyph.base.width / 2, y + glyph.base.height / 2);
        ctx.rotate(glyph.angle);
        const { sprite, width, height, pad } = pushableSprite(glyph, run, String(ctx.fillStyle));
        ctx.drawImage(
          sprite,
          -glyph.base.width / 2 - pad,
          -glyph.base.height / 2 - pad,
          width,
          height,
        );
        ctx.restore();
      } else if (!layered || !layeredGlyph(glyph))
        ctx.fillText(glyph.character, x, y + glyph.base.height / 2 + run.baseline);
    }
  }
  textLayers.endFrame();
  fragmentAtlas.endFrame();
  ctx.restore();
}
