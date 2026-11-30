import type { Renderer } from '../../../rendering/renderer';
import type { FireMask } from '../../../rendering/fire/fire-mask';
import { v } from '../../../vehicle/simulation';
import { flamethrowerDefaults, type FlamethrowerProfile } from '../../../vehicle/presets';
import type { TextFragment, TextRun } from '../../artwork/artwork-types';
import { glyphFragments } from '../../artwork/artwork-fragments';
import { letterCollisionRect } from '../../artwork/letter-motion';

type TextFireState = {
  runs: readonly TextRun[];
  burning: Map<TextFragment, { age: number; profile: Required<FlamethrowerProfile> }>;
  flameExposure: Map<TextFragment, number>;
  burned: Set<Element>;
  burnLifetime: (element?: Element) => number | undefined;
  destructibleBurnSeconds?: number;
};

/** Advance the text-fragment and SVG fire lifecycle after fire spread has run. */
export function advanceDomTextFire(state: TextFireState, dt: number, renderer: Renderer) {
  if (
    !state.burning.size &&
    !state.runs.some(
      (run) =>
        run.graphic &&
        run.glyphs.some(
          (glyph) => glyph.fireAge !== undefined && glyph.fireAge < (glyph.fireTotalSeconds ?? 0),
        ),
    )
  )
    return;
  // Masks are latest-per-piece until the fire field solves; build them only for the
  // step that solve will read. Burn progress below still advances every step.
  const emitMasks = renderer.sceneFireDue?.(dt) ?? true;
  const lifetimes = new Map<TextFragment, number>();
  for (const run of state.runs) {
    const lifetime = state.burnLifetime(run.root);
    if (lifetime === undefined) continue;
    for (const glyph of run.glyphs)
      for (const piece of glyphFragments(glyph)) lifetimes.set(piece, lifetime);
  }
  for (const [piece, fire] of [...state.burning]) {
    const burnSeconds =
      lifetimes.get(piece) ?? state.destructibleBurnSeconds ?? fire.profile.burnSeconds;
    const persistent = burnSeconds === Infinity;
    const visualBurnSeconds = persistent ? flamethrowerDefaults.burnSeconds : burnSeconds;
    fire.age = persistent ? Math.min(fire.age + dt, visualBurnSeconds * 0.42) : fire.age + dt;
    const progress = Math.min(1, fire.age / visualBurnSeconds);
    piece.burnAmount = progress;
    if (progress < 1 && piece.detached && emitMasks) {
      const rect = letterCollisionRect(piece);
      const center = v(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const width = Math.max(1, Math.ceil(piece.source?.width * 2 || rect.width * 2));
      const height = Math.max(1, Math.ceil(piece.source?.height * 2 || rect.height * 2));
      const mask: FireMask = {
        key: piece,
        alpha: piece.fireAlpha ?? Uint8Array.of(255),
        pixelWidth: piece.fireAlpha ? width : 1,
        pixelHeight: piece.fireAlpha ? height : 1,
        x: piece.base.x + (piece.detached ? piece.offset.x : 0),
        y: piece.base.y + (piece.detached ? piece.offset.y : 0),
        width: piece.base.width,
        height: piece.base.height,
        angle: piece.detached ? piece.angle : 0,
        origin: center,
        age: fire.age,
        farthest: Math.max(1, Math.hypot(rect.width, rect.height) / 2),
        spreadSeconds: Math.min(0.35, fire.profile.spreadSeconds * 0.1),
        burnSeconds: visualBurnSeconds,
        smokeRate: fire.profile.smokePerSecond,
        revision: piece.fireRevision,
      };
      renderer.emitSceneFire(mask, dt);
    }
    if (progress >= 1) {
      piece.burnFinished = true;
      piece.fireAlpha = undefined;
      piece.bitmap = undefined;
      state.burning.delete(piece);
      state.flameExposure.delete(piece);
    }
  }
  for (const run of state.runs)
    if (run.kind === 'destructible') {
      for (const glyph of run.glyphs) {
        const pieces = glyphFragments(glyph);
        const attached = pieces.filter((piece) => !piece.detached && !piece.destroyed);
        const firstBurning = attached.find((piece) => state.burning.has(piece));
        if ((firstBurning || (run.graphic && glyph.fireAge !== undefined)) && glyph.intactBitmap) {
          const fire = firstBurning ? state.burning.get(firstBurning) : undefined;
          const burnSeconds =
            state.burnLifetime(run.root) ??
            state.destructibleBurnSeconds ??
            fire?.profile.burnSeconds ??
            glyph.fireBurnSeconds ??
            flamethrowerDefaults.burnSeconds;
          const persistent = burnSeconds === Infinity;
          const sourceBurnSeconds = persistent ? flamethrowerDefaults.burnSeconds : burnSeconds;
          const spreadSeconds =
            glyph.fireSpreadSeconds ??
            (run.graphic
              ? Math.min(
                  0.25,
                  (fire?.profile.spreadSeconds ?? flamethrowerDefaults.spreadSeconds) * 0.1,
                )
              : Math.min(
                  1.2,
                  (fire?.profile.spreadSeconds ?? flamethrowerDefaults.spreadSeconds) * 0.55,
                ));
          const visualBurnSeconds = run.graphic
            ? sourceBurnSeconds * 1.02 + spreadSeconds
            : sourceBurnSeconds + (fire?.profile.spreadSeconds ?? 0) * 0.7;
          if (glyph.fireAge === undefined) {
            glyph.fireBurnSeconds = sourceBurnSeconds;
            glyph.fireSpreadSeconds = spreadSeconds;
            glyph.fireSmokeRate = fire?.profile.smokePerSecond;
            glyph.fireTotalSeconds = visualBurnSeconds;
          }
          glyph.fireAge = persistent
            ? Math.min((glyph.fireAge ?? 0) + dt, visualBurnSeconds * 0.42)
            : (glyph.fireAge ?? 0) + dt;
          glyph.fireOrigin ??= (() => {
            const rect = firstBurning ? letterCollisionRect(firstBurning) : glyph.ink;
            return v(rect.x + rect.width / 2, rect.y + rect.height / 2);
          })();
          if (
            glyph.fireMaskBitmap !== glyph.intactBitmap ||
            glyph.fireMaskDirty ||
            !glyph.fireMaskAlpha
          ) {
            const bitmap = glyph.intactBitmap;
            let pixels: Uint8ClampedArray | undefined;
            try {
              pixels = bitmap
                .getContext('2d')
                ?.getImageData(0, 0, bitmap.width, bitmap.height).data;
            } catch (error) {
              if (!run.graphic || 'viewBox' in run.graphic) throw error;
            }
            if (pixels || (run.graphic && !('viewBox' in run.graphic))) {
              const alpha = new Uint8Array(bitmap.width * bitmap.height);
              for (let index = 0; index < alpha.length; index++)
                alpha[index] = pixels ? pixels[index * 4 + 3] : 255;
              glyph.fireMaskAlpha = alpha;
              glyph.fireMaskBitmap = bitmap;
              glyph.fireMaskDirty = false;
              glyph.fireMaskRevision = (glyph.fireMaskRevision ?? 0) + 1;
            }
          }
          if (glyph.fireMaskAlpha && glyph.fireAge < visualBurnSeconds) {
            renderer.emitSceneFire(
              {
                key: glyph,
                alpha: glyph.fireMaskAlpha,
                pixelWidth: glyph.intactBitmap.width,
                pixelHeight: glyph.intactBitmap.height,
                x: glyph.ink.x,
                y: glyph.ink.y,
                width: glyph.ink.width,
                height: glyph.ink.height,
                origin: glyph.fireOrigin,
                age: glyph.fireAge,
                farthest: Math.max(1, Math.hypot(glyph.ink.width, glyph.ink.height)),
                spreadSeconds,
                burnSeconds: run.graphic ? sourceBurnSeconds : visualBurnSeconds,
                smokeRate: glyph.fireSmokeRate ?? flamethrowerDefaults.smokePerSecond,
                revision: glyph.fireMaskRevision,
              },
              dt,
            );
          }
          if (run.graphic && !persistent && glyph.fireAge >= visualBurnSeconds)
            for (const piece of attached) {
              piece.burnFinished = true;
              state.burning.delete(piece);
              state.flameExposure.delete(piece);
            }
        } else if (!glyph.intactBitmap) {
          // Minimal test scenes can provide fragments without a glyph bitmap.
          for (const piece of attached) {
            const fire = state.burning.get(piece);
            if (!fire || !piece.fireAlpha) continue;
            const burnSeconds =
              state.burnLifetime(run.root) ??
              state.destructibleBurnSeconds ??
              fire.profile.burnSeconds;
            const visualBurnSeconds =
              burnSeconds === Infinity ? flamethrowerDefaults.burnSeconds : burnSeconds;
            if (fire.age >= visualBurnSeconds) continue;
            const rect = letterCollisionRect(piece);
            renderer.emitSceneFire(
              {
                key: piece,
                alpha: piece.fireAlpha,
                pixelWidth: Math.max(1, Math.ceil(piece.source.width * 2)),
                pixelHeight: Math.max(1, Math.ceil(piece.source.height * 2)),
                x: piece.base.x,
                y: piece.base.y,
                width: piece.base.width,
                height: piece.base.height,
                origin: v(rect.x + rect.width / 2, rect.y + rect.height / 2),
                age: fire.age,
                farthest: Math.max(1, Math.hypot(rect.width, rect.height) / 2),
                spreadSeconds: Math.min(0.35, fire.profile.spreadSeconds * 0.1),
                burnSeconds: visualBurnSeconds,
                smokeRate: fire.profile.smokePerSecond,
                revision: piece.fireRevision,
              },
              dt,
            );
          }
        } else if (glyph.fireAge !== undefined) {
          glyph.fireAge = undefined;
          glyph.fireOrigin = undefined;
          glyph.fireMaskAlpha = undefined;
          glyph.fireMaskBitmap = undefined;
          glyph.fireMaskDirty = false;
        }
        glyph.burnAmount =
          run.graphic && glyph.fireAge !== undefined
            ? Math.min(1, glyph.fireAge / Math.max(0.01, glyph.fireTotalSeconds ?? 1))
            : attached.length
              ? attached.reduce((sum, piece) => sum + (piece.burnAmount ?? 0), 0) / attached.length
              : 0;
        glyph.burnFinished =
          pieces.every((piece) => piece.destroyed || piece.burnFinished) &&
          !(
            run.graphic &&
            glyph.fireAge !== undefined &&
            glyph.fireAge < (glyph.fireTotalSeconds ?? 0)
          );
        if (glyph.burnFinished) {
          glyph.bitmap = undefined;
          glyph.intactBitmap = undefined;
          glyph.fireMaskAlpha = undefined;
          glyph.fireMaskBitmap = undefined;
          glyph.fireMaskDirty = false;
          glyph.fireMaskRevision = undefined;
          glyph.fireOrigin = undefined;
          glyph.fireAge = undefined;
          glyph.fireBurnSeconds = undefined;
          glyph.fireSpreadSeconds = undefined;
          glyph.fireSmokeRate = undefined;
          glyph.fireTotalSeconds = undefined;
        }
      }
      if (run.root && run.glyphs.every((glyph) => glyph.burnFinished)) state.burned.add(run.root);
    }
}
