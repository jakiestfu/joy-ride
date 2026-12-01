import type { AlphaMask } from '../../physics/vehicle/vehicle-mask';
import type { PickupPulse } from '../../vehicle/pickup-effect';
import type { Vec2 } from '../../vehicle/simulation';

type Body = { lengthM: number; widthM: number; alpha?: AlphaMask };
const cadence = 0.055;
const hash = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Fixed-time emission follows the radial charge over painted bodywork, including damaged masks. */
export function pickupParticleOrigins(pulse: PickupPulse, body: Body, seconds: number): Vec2[] {
  if (!Number.isFinite(seconds) || seconds <= 0) return [];
  const end = Math.min(pulse.age, pulse.duration * 0.8);
  const previous = pulse.age - seconds;
  const first = previous <= 1e-7 ? 0 : Math.floor((previous + 1e-7) / cadence) + 1;
  const last = Math.floor((end + 1e-7) / cadence);
  if (first > last) return [];
  const direction = { x: Math.cos(pulse.angle), y: Math.sin(pulse.angle) };
  const reach = Math.min(
    body.lengthM / (2 * Math.max(1e-4, Math.abs(direction.x))),
    body.widthM / (2 * Math.max(1e-4, Math.abs(direction.y))),
  );
  const origin = pulse.origin
    ? { x: pulse.origin.x * body.lengthM, y: pulse.origin.y * body.widthM }
    : { x: -direction.x * reach, y: -direction.y * reach };
  const speed = Math.max(
    1.8,
    Math.min(5, ((pulse.velocity * pulse.duration) / body.lengthM) * 2.2),
  );
  const maximumRadius = Math.hypot(
    body.lengthM * 0.5 + Math.abs(origin.x),
    body.widthM * 0.5 + Math.abs(origin.y),
  );
  const points: Vec2[] = [];
  for (let batch = first; batch <= last; batch++) {
    const radius = ((batch * cadence) / pulse.duration) * speed * body.lengthM;
    for (let index = 0; index < 2; index++) {
      const seed = pulse.variation * 1999 + batch * 83 + index * 257;
      let best: Vec2 | undefined;
      let distance = Infinity;
      // Bounded sampling selects the passing wave, then continues over the charged interior.
      const desired = Math.min(radius, maximumRadius) * Math.sqrt(hash(seed + 9));
      for (let attempt = 0; attempt < 32; attempt++) {
        const u = hash(seed + attempt * 2 + 1),
          v = hash(seed + attempt * 2 + 2);
        const mask = body.alpha;
        if (
          mask &&
          !mask.solid[Math.floor(v * mask.rows) * mask.columns + Math.floor(u * mask.columns)]
        )
          continue;
        const point = { x: (u - 0.5) * body.lengthM, y: (0.5 - v) * body.widthM };
        const radialDistance = Math.hypot(point.x - origin.x, point.y - origin.y);
        if (radialDistance > radius + body.lengthM * 0.17) continue;
        const score = Math.abs(radialDistance - desired);
        if (score < distance) {
          distance = score;
          best = point;
        }
      }
      if (best) points.push(best);
    }
  }
  return points;
}
