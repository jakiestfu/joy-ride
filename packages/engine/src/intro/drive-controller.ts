import {
  clamp,
  cross,
  dot,
  magnitude,
  minus,
  v,
  type Controls,
  type Simulation,
  type Vec2,
} from '../vehicle/simulation';
import { IntroPath, type IntroSample } from './route';

/** Turn a document-space path target into the same controls a player uses. */
function driveToward(
  sim: Simulation,
  target: IntroSample,
  targetWorld: Vec2,
  documentScale: number,
): Controls {
  const body = sim.body;
  const forward = v(Math.cos(body.angle), Math.sin(body.angle));
  const toTarget = minus(targetWorld, body.position);
  const distance = magnitude(toTarget);
  const bearing =
    distance > 0.01 ? Math.atan2(cross(forward, toTarget), dot(forward, toTarget)) : 0;
  const tangent = v(target.tangent.x, -target.tangent.y);
  const tangentError = Math.atan2(cross(forward, tangent), dot(forward, tangent));
  const wheelbase = sim.car.preset.geometry.wheelbaseM;
  const wheelAngle =
    Math.atan2(2 * wheelbase * Math.sin(bearing), Math.max(distance, 1.5)) + 0.18 * tangentError;
  const speed = magnitude(body.velocity);
  const targetSpeed = target.speedPxPerSecond / documentScale;
  const steer =
    speed < 0.5 && targetSpeed < 0.5
      ? 0
      : clamp(wheelAngle / sim.car.preset.maxSteerAngleRad, -1, 1);
  const braking = speed > targetSpeed + 0.55 || (targetSpeed < 0.3 && speed > 0.25);
  return {
    throttle: braking
      ? 0
      : targetSpeed > speed + 0.3
        ? clamp((targetSpeed - speed) * 0.6, 0.25, 1)
        : 0,
    steer,
    action: braking,
    boost: false,
  };
}

/** The hero entrance is a short input sequence, not a precision parking route. */
export class IntroDriver {
  private phase: 'approach' | 'drift' | 'brake' | 'complete' = 'approach';
  private driftSeconds = 0;

  constructor(
    private route: IntroPath,
    private destination: Vec2,
  ) {}

  get complete() {
    return this.phase === 'complete';
  }

  drive(
    sim: Simulation,
    position: Vec2,
    documentScale: number,
    seconds: number,
    targetWorld: (point: Vec2) => Vec2,
  ): Controls {
    const speed = magnitude(sim.body.velocity);
    const distance = magnitude(minus(this.destination, position));
    const sample = this.route.guide(position, speed * documentScale, documentScale);
    const neutral: Controls = { throttle: 0, steer: 0, action: false, boost: false };
    if (this.phase === 'complete') return neutral;

    if (this.phase === 'approach') {
      // Leave enough room to rotate under throttle and Space, then brake to a stop.
      const brakingDistance =
        ((speed * speed) / (2 * sim.car.preset.handbrakeDecelerationMps2)) * documentScale;
      if (
        distance <= Math.max(350, brakingDistance + 80) &&
        speed > sim.car.preset.drift.entrySpeedMps
      )
        this.phase = 'drift';
      else if (this.route.complete) this.phase = 'brake';
      else return driveToward(sim, sample, targetWorld(sample.point), documentScale);
    }

    if (this.phase === 'drift') {
      this.driftSeconds += seconds;
      const follow = driveToward(sim, sample, targetWorld(sample.point), documentScale);
      if (distance < 160 || this.driftSeconds > 0.9) this.phase = 'brake';
      else return { throttle: 1, steer: Math.min(follow.steer, -0.3), action: true, boost: false };
    }

    if (speed < 0.3) {
      this.phase = 'complete';
      return neutral;
    }
    return { throttle: 0, steer: 0, action: true, boost: false };
  }
}
