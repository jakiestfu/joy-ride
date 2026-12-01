import { magnitude, minus, plus, times, type Vec2 } from '../../vehicle/simulation';
import { letterCollisionRect, type LetterMotion } from '../artwork/letter-motion';

/** A fixed world-space reach, shared by the physics and the radius indicator. */
export const attractorRadiusM = 7;

export type AttractorField = {
  center: Vec2;
  velocity: Vec2;
  radiusPx: number;
};

/** Pull nearby debris without capturing it or prescribing an orbit. */
export function attractPiece(
  piece: LetterMotion,
  field: AttractorField | null,
  dt: number,
  liftPushable = false,
): boolean {
  if (!field || field.radiusPx <= 0 || (!piece.detached && !liftPushable)) {
    piece.attractorInfluenced = false;
    return false;
  }
  const rect = letterCollisionRect(piece);
  const position = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const offset = minus(position, field.center);
  const distance = magnitude(offset);
  if (distance > field.radiusPx) {
    piece.attractorInfluenced = false;
    return false;
  }
  if (!piece.detached) piece.detached = true;
  piece.attractorInfluenced = true;

  // A capped spring follows the moving field but cannot lock a piece to it.
  // Existing tangential momentum can make an arc; a fast car can outrun the
  // field's maximum acceleration and leave the piece behind.
  const pull = times(offset, -Math.min(1, 300 / Math.max(1, distance * 5)) * 5);
  const relativeVelocity = minus(field.velocity, piece.velocity);
  const acceleration = plus(pull, times(relativeVelocity, 0.15));
  piece.velocity = plus(piece.velocity, times(acceleration, Math.max(0, dt)));
  piece.spin *= Math.exp(-0.7 * Math.max(0, dt));
  return true;
}
