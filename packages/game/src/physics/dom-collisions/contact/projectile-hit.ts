import { magnitude, plus, times, v, type Vec2 } from '../../../vehicle/simulation';
import { letterCollisionRect } from '../../artwork/letter-motion';
import { sweepCircleRect } from '../../collision/rocket-collision';
import type { Rect, Glyph, TextFragment, TextRun } from '../../artwork/artwork-types';
import type { CombustibleObject } from '../combustion/combustible-object';

export type ProjectileHit = {
  point: Vec2;
  kind: 'wall' | 'pushable' | 'destructible' | 'combustible';
  glyph?: Glyph;
  piece?: TextFragment;
  combustible?: CombustibleObject;
};
type DomProjectileScene = {
  walls: readonly { rect: Rect }[];
  combustibles: Iterable<CombustibleObject>;
  runs: readonly TextRun[];
};

/** A carved or naturally empty tile no longer blocks bullets or rockets. */
function fragmentInkHit(from: Vec2, to: Vec2, radius: number, piece: TextFragment): number | null {
  if (!piece.fireAlpha || sweepCircleRect(from, to, radius, letterCollisionRect(piece)) === null)
    return null;
  const delta = v(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(magnitude(delta) / Math.max(0.65, radius * 0.5)));
  const center = v(
    piece.base.x + piece.base.width / 2 + (piece.detached ? piece.offset.x : 0),
    piece.base.y + piece.base.height / 2 + (piece.detached ? piece.offset.y : 0),
  );
  const cosine = Math.cos(piece.detached ? piece.angle : 0);
  const sine = Math.sin(piece.detached ? piece.angle : 0);
  const width = Math.max(1, Math.ceil(piece.source.width * 2));
  const height = Math.max(1, Math.ceil(piece.source.height * 2));
  const reach = Math.max(1, Math.ceil(radius * 2));
  for (let step = 0; step <= steps; step++) {
    const time = step / steps;
    const point = plus(from, times(delta, time));
    const dx = point.x - center.x,
      dy = point.y - center.y;
    const px = Math.round((dx * cosine + dy * sine + piece.source.width / 2) * 2);
    const py = Math.round((-dx * sine + dy * cosine + piece.source.height / 2) * 2);
    const diagonal = Math.round(reach * 0.7);
    for (const [ox, oy] of [
      [0, 0],
      [reach, 0],
      [-reach, 0],
      [0, reach],
      [0, -reach],
      [diagonal, diagonal],
      [-diagonal, diagonal],
      [diagonal, -diagonal],
      [-diagonal, -diagonal],
    ]) {
      const x = px + ox,
        y = py + oy;
      if (x >= 0 && y >= 0 && x < width && y < height && piece.fireAlpha[y * width + x] > 64)
        return time;
    }
  }
  return null;
}

export function firstDomProjectileHit(
  state: DomProjectileScene,
  from: Vec2,
  to: Vec2,
  radius: number,
  ignoredPieces?: ReadonlySet<TextFragment>,
): ProjectileHit | null {
  let nearest: {
    time: number;
    kind: ProjectileHit['kind'];
    glyph?: Glyph;
    piece?: TextFragment;
    combustible?: CombustibleObject;
  } | null = null;
  const consider = (
    rect: Rect,
    kind: ProjectileHit['kind'],
    glyph?: Glyph,
    piece?: TextFragment,
  ) => {
    const time = piece?.fireAlpha
      ? fragmentInkHit(from, to, radius, piece)
      : sweepCircleRect(from, to, radius, rect);
    if (time !== null && (!nearest || time < nearest.time)) nearest = { time, kind, glyph, piece };
  };
  for (const wall of state.walls) consider(wall.rect, 'wall');
  for (const object of state.combustibles)
    if (object.explodedAt === null) {
      const time = sweepCircleRect(from, to, radius, object.rect);
      if (time !== null && (!nearest || time < nearest.time))
        nearest = { time, kind: 'combustible', combustible: object };
    }
  for (const run of state.runs)
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished) continue;
      if (run.kind === 'pushable') consider(letterCollisionRect(glyph), 'pushable', glyph);
      else {
        const crossesOriginal = sweepCircleRect(from, to, radius, glyph.ink) !== null;
        for (const piece of glyph.fragments ?? []) {
          if (piece.destroyed || piece.burnFinished || ignoredPieces?.has(piece)) continue;
          if (!crossesOriginal && !piece.detached) continue;
          consider(letterCollisionRect(piece), 'destructible', glyph, piece);
        }
      }
    }
  if (!nearest) return null;
  const hit = nearest as {
    time: number;
    kind: ProjectileHit['kind'];
    glyph?: Glyph;
    piece?: TextFragment;
    combustible?: CombustibleObject;
  };
  const point = plus(from, times(v(to.x - from.x, to.y - from.y), hit.time));
  return {
    point,
    kind: hit.kind,
    glyph: hit.glyph,
    piece: hit.piece,
    combustible: hit.combustible,
  };
}
