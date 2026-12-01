import { magnitude, times, v, type Vec2 } from '../../../vehicle/simulation';
import { glyphFragments, strikeFragment } from '../../artwork/artwork-fragments';
import type { Glyph, TextFragment, TextRun, Rect } from '../../artwork/artwork-types';
import { hitLetter, letterCollisionRect, type LetterMotion } from '../../artwork/letter-motion';
import type { AreaImpact } from '../../collision/area-impact';
import { flamethrowerDefaults, type FlamethrowerProfile } from '../../../vehicle/presets';
import type { CombustibleObject } from '../combustion/combustible-object';

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

type DomAreaImpactState = {
  combustibles: Iterable<CombustibleObject>;
  runs: readonly TextRun[];
  burning: Map<TextFragment, { age: number; profile: Required<FlamethrowerProfile> }>;
  flameExposure: Map<TextFragment, number>;
};

type DomAreaImpactOperations = {
  damageCombustible: (object: CombustibleObject, multiplier: number) => void;
  notify: (type: 'hit' | 'ignite', element?: Element) => void;
  burnProfile: (
    element: Element | undefined,
    fallback: Required<FlamethrowerProfile>,
  ) => Required<FlamethrowerProfile>;
  blastInk: (glyph: Glyph, center: Vec2, radius: number) => void;
  carveInk: (glyph: Glyph, piece: TextFragment, center: Vec2, radius: number) => void;
};

/** Apply an area blast to DOM artwork and combustible objects. */
export function applyDomAreaImpact(
  point: Vec2,
  profile: AreaImpact,
  affected: Set<unknown>,
  state: DomAreaImpactState,
  operations: DomAreaImpactOperations,
) {
  const power = profile.impulse;
  const directed = profile.impulseDirection;
  const directedLength = directed ? Math.hypot(directed.x, directed.y) : 0;
  const shove =
    directed && Number.isFinite(directedLength) && directedLength > 0.001
      ? times(directed, 1 / directedLength)
      : null;
  const blastRadius = profile.radiusPx;
  const coreRadius = profile.coreRadiusPx;
  for (const object of state.combustibles) {
    if (object.explodedAt !== null || affected.has(object)) continue;
    const dx = Math.max(object.rect.x - point.x, 0, point.x - object.rect.x - object.rect.width);
    const dy = Math.max(object.rect.y - point.y, 0, point.y - object.rect.y - object.rect.height);
    const distance = Math.hypot(dx, dy);
    if (distance <= blastRadius) {
      affected.add(object);
      operations.damageCombustible(
        object,
        (profile.damage / 100) * Math.max(0.2, 1 - (distance / blastRadius) * 0.7),
      );
    }
  }
  for (const run of state.runs)
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished || affected.has(glyph)) continue;
      const bounds = letterCollisionRect(glyph);
      const distanceToGlyph = Math.hypot(
        Math.max(bounds.x - point.x, 0, point.x - bounds.x - bounds.width),
        Math.max(bounds.y - point.y, 0, point.y - bounds.y - bounds.height),
      );
      if (
        distanceToGlyph > blastRadius &&
        !(glyph.fragments ?? []).some((piece) => {
          const r = letterCollisionRect(piece);
          return (
            Math.hypot(
              Math.max(r.x - point.x, 0, point.x - r.x - r.width),
              Math.max(r.y - point.y, 0, point.y - r.y - r.height),
            ) <= blastRadius
          );
        })
      )
        continue;
      affected.add(glyph);
      operations.notify('hit', glyph.root);
      if (glyph.breakable === false) {
        if (profile.ignite && glyph.burnable)
          for (const piece of glyphFragments(glyph))
            if (!piece.burnFinished && !piece.destroyed) {
              state.burning.set(piece, {
                age: 0,
                profile: operations.burnProfile(glyph.root, flamethrowerDefaults),
              });
              operations.notify('ignite', glyph.root);
            }
        // Unbreakable does not mean immovable: pushables still receive the impulse.
        if (run.kind !== 'pushable') continue;
      }
      if (
        profile.damage > 0 &&
        run.kind === 'destructible' &&
        overlaps(glyph.ink, {
          x: point.x - coreRadius,
          y: point.y - coreRadius,
          width: coreRadius * 2,
          height: coreRadius * 2,
        })
      )
        operations.blastInk(glyph, point, coreRadius);
      const bodies: LetterMotion[] =
        run.kind === 'destructible'
          ? (glyph.fragments ?? []).filter((piece) => !piece.destroyed && !piece.burnFinished)
          : [glyph];
      for (const body of bodies) {
        const rect = letterCollisionRect(body);
        const center = v(rect.x + rect.width / 2, rect.y + rect.height / 2);
        const away = v(center.x - point.x, center.y - point.y);
        const distance = magnitude(away);
        if (distance > blastRadius) continue;
        if (
          profile.damage > 0 &&
          run.kind === 'destructible' &&
          body.detached &&
          distance < coreRadius
        ) {
          operations.carveInk(glyph, body as TextFragment, point, coreRadius);
          if ((body as TextFragment).destroyed) continue;
        }
        const direction =
          shove ??
          (distance > 1
            ? times(away, 1 / distance)
            : v(Math.cos(Math.random() * Math.PI * 2), Math.sin(Math.random() * Math.PI * 2)));
        const falloff = Math.max(0.15, 1 - distance / blastRadius);
        const velocity = times(direction, (140 + 700 * falloff) * power);
        if (run.kind === 'destructible') {
          const piece = body as TextFragment;
          if (profile.damage > 0 && distance < coreRadius && !piece.fireAlpha) {
            piece.destroyed = true;
            piece.bitmap = undefined;
            state.burning.delete(piece);
            state.flameExposure.delete(piece);
          } else {
            if (profile.impulse > 0)
              strikeFragment(glyph, piece, velocity, direction, (Math.random() - 0.5) * 16);
            if (
              profile.ignite &&
              glyph.burnable !== false &&
              !piece.destroyed &&
              !piece.burnFinished &&
              !state.burning.has(piece)
            ) {
              state.burning.set(piece, {
                age: 0,
                profile: operations.burnProfile(glyph.root, flamethrowerDefaults),
              });
              operations.notify('ignite', glyph.root);
            }
          }
        } else if (profile.impulse > 0)
          hitLetter(body, velocity, direction, (Math.random() - 0.5) * 16);
      }
      if (run.kind === 'destructible') {
        glyph.burnFinished =
          glyphFragments(glyph).every((piece) => piece.destroyed || piece.burnFinished) &&
          !(run.graphic && glyph.fireAge !== undefined);
        if (glyph.burnFinished) {
          glyph.bitmap = undefined;
          glyph.intactBitmap = undefined;
        }
      }
    }
}
