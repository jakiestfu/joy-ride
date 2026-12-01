import type { Renderer } from '../../../rendering/renderer';
import { v, type Vec2 } from '../../../vehicle/simulation';
import type { Rect } from '../../artwork/artwork-types';
import type { CombustibleMask } from '../../combustion/combustible-mask';
import {
  Burnable,
  combustibleConfig,
  combustibleEmission,
  combustibleExplosionEmission,
  combustibleStage,
} from '../../combustion/combustible';

type FuelObject = Burnable & CombustibleMask & { rect: Rect; origin: Vec2 };

/** Advance a fuel object's visible fire and one-shot blast from its health lifecycle. */
export function advanceDomCombustibleFire(
  object: FuelObject,
  dt: number,
  renderer: Renderer,
  blastRadiusPx: number | undefined,
  onExplosion: (center: Vec2) => void,
) {
  if (combustibleStage(object.health, object.maxHealth) === 'intact') return;
  const rect = object.rect;
  const center = v(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const blastRadius =
    blastRadiusPx ??
    Math.max(combustibleConfig.blastRadiusPx, Math.max(rect.width, rect.height) * 0.65 + 35);
  if (object.explodedAt !== null && !object.blastQueued) {
    object.blastQueued = true;
    renderer.emitCombustibleExplosion(center, blastRadius);
    onExplosion(center);
  }
  if (object.explodedAt !== null) {
    object.blastAge += dt;
    if (object.blastAge < combustibleConfig.fireballSeconds)
      renderer.emitSceneFire(
        {
          key: object,
          alpha: object.alpha,
          pixelWidth: object.pixelWidth,
          pixelHeight: object.pixelHeight,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          origin: center,
          farthest: Math.max(1, Math.hypot(rect.width, rect.height)),
          ...combustibleExplosionEmission(object.blastAge),
        },
        dt,
      );
    if (object.blastAge < 0.36 && object.blastAge - object.lastBlastEmission >= 1 / 30) {
      renderer.emitCombustibleBlast(center, blastRadius, object.blastAge);
      object.lastBlastEmission = object.blastAge;
    }
    return;
  }
  const emission = combustibleEmission(object.health, object.maxHealth, rect.width, rect.height);
  if (!emission) return;
  renderer.emitSceneFire(
    {
      key: object,
      alpha: object.alpha,
      pixelWidth: object.pixelWidth,
      pixelHeight: object.pixelHeight,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      origin: object.origin,
      farthest: Math.max(1, Math.hypot(rect.width, rect.height)),
      ...emission,
    },
    dt,
  );
}
