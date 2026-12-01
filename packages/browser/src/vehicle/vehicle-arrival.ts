import {
  clamp,
  magnitude,
  type Controls,
  type Simulation,
  type Vec2,
  v,
} from '@joy-ride/engine/simulation';
import type { PlayerEntryOptions } from '../contracts';
import { serviceBrakeDeceleration } from '@joy-ride/engine/vehicles';

/** Enter from the player's current side of a target with a short handbrake skid. */
export function driveHereArrival(
  target: Element,
  origin: { xPx: number; yPx: number; angleRad: number } | null,
): PlayerEntryOptions {
  const box = target.getBoundingClientRect();
  const destinationX = box.left + window.scrollX + box.width / 2;
  const destinationY = box.top + window.scrollY + box.height / 2;
  const dx = destinationX - (origin?.xPx ?? destinationX - 185);
  const dy = destinationY - (origin?.yPx ?? destinationY);
  return {
    target,
    approach: {
      angleRad: Math.hypot(dx, dy) > 1 ? Math.atan2(dy, dx) : -(origin?.angleRad ?? 0),
      distancePx: 185,
      fadeFraction: 0.5,
    },
    handbrake: { steer: 0.04 },
  };
}

function rollingDragPerSpeed(sim: Simulation) {
  const car = sim.car;
  return (car.rollingResistance * (4 + 2 * car.handbrakeStrength * 7)) / sim.body.mass;
}

function predictedHandbrakeDeceleration(sim: Simulation, speedMps: number) {
  const car = sim.car;
  // Rolling drag falls as the car slows, so estimate it below the entry speed.
  return (
    car.preset.handbrakeDecelerationMps2 +
    car.preset.coastDecelerationMps2 +
    rollingDragPerSpeed(sim) * speedMps * 0.75
  );
}

function predictedSkidDistance(sim: Simulation, speedMps: number, documentScale: number) {
  return (
    (speedMps * speedMps * documentScale) / (2 * predictedHandbrakeDeceleration(sim, speedMps))
  );
}

function speedForSkidDistance(sim: Simulation, distancePx: number, documentScale: number) {
  let low = 0;
  let high = 60;
  for (let index = 0; index < 14; index++) {
    const mid = (low + high) / 2;
    if (predictedSkidDistance(sim, mid, documentScale) < distancePx) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function planVehicleArrival(
  options: PlayerEntryOptions,
  sim: Simulation,
  documentScale: number,
) {
  const { handbrake, stopAt } = options;
  const approach = {
    angleRad: options.approach?.angleRad ?? 0,
    distancePx: options.approach?.distancePx ?? 185,
    initialSpeedMps: options.approach?.initialSpeedMps,
    fadeFraction: options.approach?.fadeFraction ?? 0.5,
  };
  const values = [
    approach.angleRad,
    approach.distancePx,
    approach.initialSpeedMps ?? 1,
    approach.fadeFraction,
    handbrake?.steer ?? 0,
    stopAt?.x ?? 0.5,
    stopAt?.y ?? 0.5,
    stopAt?.offsetXPx ?? 0,
    stopAt?.offsetYPx ?? 0,
    documentScale,
  ];
  if (
    !values.every(Number.isFinite) ||
    approach.distancePx <= 0 ||
    (approach.initialSpeedMps !== undefined && approach.initialSpeedMps <= 0) ||
    approach.fadeFraction < 0 ||
    approach.fadeFraction > 1 ||
    Math.abs(handbrake?.steer ?? 0) > 1 ||
    documentScale <= 0
  )
    return null;
  let target: Element | { xPx: number; yPx: number } | null;
  try {
    target =
      typeof options.target === 'string' ? document.querySelector(options.target) : options.target;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SyntaxError') return null;
    throw error;
  }
  if (!target) return null;
  const destination =
    'xPx' in target
      ? v(target.xPx, target.yPx)
      : (() => {
          if (!target.isConnected) return null;
          const box = target.getBoundingClientRect();
          return v(
            box.left + window.scrollX + box.width * (stopAt?.x ?? 0.5),
            box.top + window.scrollY + box.height * (stopAt?.y ?? 0.5),
          );
        })();
  if (!destination || !Number.isFinite(destination.x) || !Number.isFinite(destination.y))
    return null;
  destination.x += stopAt?.offsetXPx ?? 0;
  destination.y += stopAt?.offsetYPx ?? 0;
  const direction = v(Math.cos(approach.angleRad), Math.sin(approach.angleRad));
  const speed =
    approach.initialSpeedMps ?? speedForSkidDistance(sim, approach.distancePx, documentScale);
  const requiredDeceleration = (speed * speed * documentScale) / (2 * approach.distancePx);
  const serviceBrake = clamp(
    (requiredDeceleration - predictedHandbrakeDeceleration(sim, speed)) /
      serviceBrakeDeceleration(sim.car.preset),
    0,
    1,
  );
  const drag = rollingDragPerSpeed(sim);
  const baseDeceleration = Math.max(
    0.01,
    sim.car.preset.handbrakeDecelerationMps2 +
      sim.car.preset.coastDecelerationMps2 +
      serviceBrake * serviceBrakeDeceleration(sim.car.preset),
  );
  const stopDurationSeconds =
    drag > 0 ? Math.log1p((drag * speed) / baseDeceleration) / drag : speed / baseDeceleration;
  return {
    destination,
    start: v(
      destination.x - direction.x * approach.distancePx,
      destination.y - direction.y * approach.distancePx,
    ),
    headingRad: -approach.angleRad,
    velocity: v(direction.x * speed, -direction.y * speed),
    fadeDurationSeconds: stopDurationSeconds * approach.fadeFraction,
    steer: handbrake?.steer ?? 0,
    serviceBrake,
  };
}

/** The car is already at speed and handbraking before its first visible frame. */
export class VehicleArrival {
  private elapsedSeconds = 0;
  private done = false;

  constructor(
    private readonly fadeDurationSeconds: number,
    private readonly steer: number,
    private readonly serviceBrake = 0,
  ) {}

  get opacity() {
    return this.fadeDurationSeconds === 0
      ? 1
      : clamp(this.elapsedSeconds / this.fadeDurationSeconds, 0, 1);
  }

  get complete() {
    return this.done;
  }

  drive(
    sim: Simulation,
    _position: Vec2,
    _documentScale: number,
    seconds: number,
    _targetWorld?: (point: Vec2) => Vec2,
  ): Controls {
    this.elapsedSeconds += seconds;
    if (magnitude(sim.body.velocity) < 0.45 || this.elapsedSeconds > 3) {
      this.done = true;
      return { throttle: 0, steer: 0, action: false, boost: false };
    }
    return {
      throttle: 0,
      steer: this.steer,
      action: true,
      brake: this.serviceBrake,
      boost: false,
    };
  }
}
