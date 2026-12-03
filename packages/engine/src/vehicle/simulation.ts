/** Metres, seconds, radians, newtons. The canvas is only a view of this state. */
import { serviceBrakeDeceleration, vehiclePresets, type VehiclePreset } from './presets';
import { VehicleStatusEffects, boostStatusEffect, vehicleStatusEffects } from './status-effects';
import {
  Burnable,
  combustibleConfig,
  vehicleCombustionConfig,
} from '../physics/combustion/combustible';
import { cloneState } from '../state/clone-state';
import { boostDurationSeconds } from './boost-duration';
export type Vec2 = { x: number; y: number };
export type VehicleMode = 'car' | 'ship' | 'brick';
export type Controls = {
  throttle: number;
  /** Service brake, separate from reverse throttle and the drift handbrake. */
  brake?: number;
  steer: number;
  action: boolean;
  boost?: boolean;
  /** Raw numbered input, resolved by each vehicle before policy and physics. */
  slots?: readonly number[];
  slotPresses?: readonly number[];
  eject?: boolean;
  machineGun?: boolean;
  flamethrower?: boolean;
  rocket?: boolean;
  ghost?: boolean;
};

export const v = (x = 0, y = 0): Vec2 => ({ x, y });
export const plus = (a: Vec2, b: Vec2) => v(a.x + b.x, a.y + b.y);
export const minus = (a: Vec2, b: Vec2) => v(a.x - b.x, a.y - b.y);
export const times = (a: Vec2, n: number) => v(a.x * n, a.y * n);
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x;
export const magnitude = (a: Vec2) => Math.hypot(a.x, a.y);
export const rotate = (a: Vec2, angle: number) => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return v(a.x * c - a.y * s, a.x * s + a.y * c);
};
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const wrappedAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** The stable circle used by the arcade donut assist at full throttle and lock. */
export function donutCircle(preset: VehiclePreset) {
  const speed = clamp(5.8 + (preset.engineForceN / preset.massKg) * 0.12, 6.5, 8.5);
  const spin = clamp(
    ((speed * Math.tan(preset.maxSteerAngleRad)) / preset.geometry.wheelbaseM) * 0.62,
    1.3,
    1.8,
  );
  return { speed, radius: speed / spin };
}

export class Body {
  mass = 1000;
  inertia = (this.mass * (4 ** 2 + 2 ** 2)) / 12;
  position = v();
  velocity = v();
  angle = 0;
  spin = 0;
  private force = v();
  private torque = 0;

  captureState() {
    return cloneState({
      mass: this.mass,
      inertia: this.inertia,
      position: this.position,
      velocity: this.velocity,
      angle: this.angle,
      spin: this.spin,
      force: this.force,
      torque: this.torque,
    });
  }

  restoreState(state: ReturnType<Body['captureState']>) {
    const restored = cloneState(state);
    this.mass = restored.mass;
    this.inertia = restored.inertia;
    this.position = restored.position;
    this.velocity = restored.velocity;
    this.angle = restored.angle;
    this.spin = restored.spin;
    this.force = restored.force;
    this.torque = restored.torque;
  }

  reset() {
    this.position = v();
    this.velocity = v();
    this.angle = 0;
    this.spin = 0;
    this.force = v();
    this.torque = 0;
  }
  world(local: Vec2) {
    return plus(this.position, rotate(local, this.angle));
  }
  local(world: Vec2) {
    return rotate(minus(world, this.position), -this.angle);
  }
  velocityAt(point: Vec2) {
    const offset = minus(point, this.position);
    return plus(this.velocity, v(-this.spin * offset.y, this.spin * offset.x));
  }
  push(force: Vec2, point = this.position) {
    this.force = plus(this.force, force);
    this.torque += cross(minus(point, this.position), force);
  }
  impulse(force: Vec2, point = this.position) {
    this.velocity = plus(this.velocity, times(force, 1 / this.mass));
    this.spin += cross(minus(point, this.position), force) / this.inertia;
  }
  tick(dt: number) {
    this.velocity = plus(this.velocity, times(this.force, dt / this.mass));
    this.spin += (this.torque * dt) / this.inertia;
    this.position = plus(this.position, times(this.velocity, dt));
    this.angle += this.spin * dt;
    this.force = v();
    this.torque = 0;
  }
}

export type Tire = {
  local: Vec2;
  front: boolean;
  angle: number;
  skidding: boolean;
  lateralSpeed: number;
  slipSpeedMps: number;
  /** Signed tread speed along the wheel heading, including driven spin or a locked rear axle. */
  wheelSurfaceSpeedMps: number;
  slip: number;
  heat: number;
  spinning: boolean;
  lateralForceN: number;
  gripUtilization: number;
};

export class Car extends Burnable {
  /** Health/combustion is independent of visual dents and collision physics. */
  destructible = true;
  override get stage(): Burnable['stage'] {
    return this.destructible ? super.stage : 'intact';
  }
  override damage(amount: number, now = performance.now()) {
    return this.destructible ? super.damage(amount, now) : false;
  }
  tires: Tire[] = [];
  engineForce = 0;
  rollingResistance = 0;
  lateralResistance = 0;
  handbrakeStrength = 0;
  drifting = false;
  donuting = false;
  burnout = false;
  launchSpinSeconds = 0;
  boostCharge = 0;
  boostReady = false;
  get boostActive() {
    return this.statusEffects.remaining('boost') > 0;
  }
  burnOriginLocal = v(0.7, 0);
  readonly statusEffects = new VehicleStatusEffects();
  get oilDistanceRemainingM() {
    return this.statusEffects.remaining('oil');
  }
  get oilGripFactor() {
    return this.statusEffects.factorFrom('oil', 'grip', undefined, this.tires.length || 4);
  }
  oilGripFactorFor(index: number) {
    return this.statusEffects.factorFrom('oil', 'grip', index);
  }
  coatWithOil(index?: number) {
    if (index === undefined)
      for (let wheel = 0; wheel < this.tires.length; wheel++)
        this.statusEffects.apply('oil', vehicleStatusEffects.oil, wheel);
    else if (index >= 0 && index < this.tires.length)
      this.statusEffects.apply('oil', vehicleStatusEffects.oil, index);
  }
  coatWithMud(index?: number) {
    if (index === undefined)
      for (let wheel = 0; wheel < this.tires.length; wheel++)
        this.statusEffects.apply('mud', vehicleStatusEffects.mud, wheel);
    else if (index >= 0 && index < this.tires.length)
      this.statusEffects.apply('mud', vehicleStatusEffects.mud, index);
  }
  washWheel(index: number) {
    if (index >= 0 && index < this.tires.length) {
      this.statusEffects.clearTire(index);
      this.tires[index].heat = 0;
    }
  }
  advanceOil(distanceM: number) {
    this.statusEffects.advance(distanceM, 0);
  }
  frontLoadFraction = 0.5;
  slideAngleRad = 0;
  countersteering = false;
  private driftDirection = 0;
  private driftStart: { position: Vec2; velocity: Vec2; angle: number; spin: number } | null = null;
  private donutDirection = 0;
  private steeringAngle = 0;
  private steeringReferenceSpeed = 0;
  private previousVelocity: Vec2 | null = null;
  private longitudinalAcceleration = 0;
  private burnoutSeconds = 0;
  private boostChargeSeconds = 0;
  private boostUsed = false;
  private launchPeakRpm = 0;
  private launchAssistElapsed = 0;
  private launchAssistGainMps = 0;
  preset: VehiclePreset = vehiclePresets.porsche911997;

  constructor() {
    super(vehicleCombustionConfig.defaultHealth);
    this.configure(vehiclePresets.porsche911997);
  }

  captureState() {
    return cloneState({
      maxHealth: this.maxHealth,
      health: this.health,
      explodedAt: this.explodedAt,
      blastQueued: this.blastQueued,
      blastAge: this.blastAge,
      lastBlastEmission: this.lastBlastEmission,
      lastDamageAt: this.lastDamageAt,
      healthBarShownAt: this.healthBarShownAt,
      destructible: this.destructible,
      tires: this.tires,
      engineForce: this.engineForce,
      rollingResistance: this.rollingResistance,
      lateralResistance: this.lateralResistance,
      handbrakeStrength: this.handbrakeStrength,
      drifting: this.drifting,
      donuting: this.donuting,
      burnout: this.burnout,
      launchSpinSeconds: this.launchSpinSeconds,
      boostCharge: this.boostCharge,
      boostReady: this.boostReady,
      burnOriginLocal: this.burnOriginLocal,
      frontLoadFraction: this.frontLoadFraction,
      slideAngleRad: this.slideAngleRad,
      countersteering: this.countersteering,
      driftDirection: this.driftDirection,
      driftStart: this.driftStart,
      donutDirection: this.donutDirection,
      steeringAngle: this.steeringAngle,
      steeringReferenceSpeed: this.steeringReferenceSpeed,
      previousVelocity: this.previousVelocity,
      longitudinalAcceleration: this.longitudinalAcceleration,
      burnoutSeconds: this.burnoutSeconds,
      boostChargeSeconds: this.boostChargeSeconds,
      boostUsed: this.boostUsed,
      launchPeakRpm: this.launchPeakRpm,
      launchAssistElapsed: this.launchAssistElapsed,
      launchAssistGainMps: this.launchAssistGainMps,
      statusEffects: this.statusEffects.captureState(),
    });
  }

  restoreState(state: ReturnType<Car['captureState']>) {
    const restored = cloneState(state);
    this.maxHealth = restored.maxHealth;
    this.health = restored.health;
    this.explodedAt = restored.explodedAt;
    this.blastQueued = restored.blastQueued;
    this.blastAge = restored.blastAge;
    this.lastBlastEmission = restored.lastBlastEmission;
    this.lastDamageAt = restored.lastDamageAt;
    this.healthBarShownAt = restored.healthBarShownAt;
    this.destructible = restored.destructible;
    this.tires = restored.tires;
    this.engineForce = restored.engineForce;
    this.rollingResistance = restored.rollingResistance;
    this.lateralResistance = restored.lateralResistance;
    this.handbrakeStrength = restored.handbrakeStrength;
    this.drifting = restored.drifting;
    this.donuting = restored.donuting;
    this.burnout = restored.burnout;
    this.launchSpinSeconds = restored.launchSpinSeconds;
    this.boostCharge = restored.boostCharge;
    this.boostReady = restored.boostReady;
    this.burnOriginLocal = restored.burnOriginLocal;
    this.frontLoadFraction = restored.frontLoadFraction;
    this.slideAngleRad = restored.slideAngleRad;
    this.countersteering = restored.countersteering;
    this.driftDirection = restored.driftDirection;
    this.driftStart = restored.driftStart;
    this.donutDirection = restored.donutDirection;
    this.steeringAngle = restored.steeringAngle;
    this.steeringReferenceSpeed = restored.steeringReferenceSpeed;
    this.previousVelocity = restored.previousVelocity;
    this.longitudinalAcceleration = restored.longitudinalAcceleration;
    this.burnoutSeconds = restored.burnoutSeconds;
    this.boostChargeSeconds = restored.boostChargeSeconds;
    this.boostUsed = restored.boostUsed;
    this.launchPeakRpm = restored.launchPeakRpm;
    this.launchAssistElapsed = restored.launchAssistElapsed;
    this.launchAssistGainMps = restored.launchAssistGainMps;
    this.statusEffects.restoreState(restored.statusEffects);
  }

  takeImpact(speedMps: number, localPoint = v(0.7, 0)) {
    const wasBurning = this.stage === 'burning';
    const impactDamage =
      Math.max(0, speedMps - vehicleCombustionConfig.impactThresholdMps) *
      vehicleCombustionConfig.impactDamagePerMps;
    const exploded = this.damage(
      Math.min(impactDamage, this.maxHealth * vehicleCombustionConfig.maxImpactDamageFraction),
    );
    if (!wasBurning && this.health > 0 && this.healthFraction <= combustibleConfig.ignitionFraction)
      this.burnOriginLocal = { ...localPoint };
    return exploded;
  }

  advanceBurn(dt: number) {
    if (this.stage === 'burning')
      return this.damage(vehicleCombustionConfig.burningDamagePerSecond * Math.max(0, dt));
    return false;
  }

  configure(preset: VehiclePreset) {
    this.preset = preset;
    this.engineForce = preset.engineForceN;
    this.rollingResistance = preset.rollingResistance;
    this.lateralResistance = preset.lateralResistance;
    this.handbrakeStrength = preset.handbrakeStrength;
    const { geometry } = preset;
    this.tires = [
      {
        x: geometry.rearAxleXM ?? -geometry.wheelbaseM / 2,
        track: geometry.rearTrackWidthM ?? geometry.trackWidthM,
        front: false,
      },
      {
        x: geometry.frontAxleXM ?? geometry.wheelbaseM / 2,
        track: geometry.frontTrackWidthM ?? geometry.trackWidthM,
        front: true,
      },
    ].flatMap(({ x, track, front }) => {
      return [-track / 2, track / 2].map((y) => ({
        local: v(x, y),
        front,
        angle: 0,
        skidding: false,
        lateralSpeed: 0,
        slipSpeedMps: 0,
        wheelSurfaceSpeedMps: 0,
        slip: 0,
        heat: 0,
        spinning: false,
        lateralForceN: 0,
        gripUtilization: 0,
      }));
    });
    this.reset();
  }

  reset() {
    this.resetBurnable(this.preset.health ?? vehicleCombustionConfig.defaultHealth);
    this.burnOriginLocal = v(0.7, 0);
    this.drifting = false;
    this.donuting = false;
    this.frontLoadFraction = this.preset.frontWeightFraction ?? 0.5;
    this.slideAngleRad = 0;
    this.countersteering = false;
    this.driftDirection = 0;
    this.driftStart = null;
    this.donutDirection = 0;
    this.steeringAngle = 0;
    this.steeringReferenceSpeed = 0;
    this.previousVelocity = null;
    this.longitudinalAcceleration = 0;
    this.burnout = false;
    this.burnoutSeconds = 0;
    this.launchPeakRpm = 0;
    this.boostChargeSeconds = 0;
    this.boostUsed = false;
    this.boostCharge = 0;
    this.boostReady = false;
    this.launchSpinSeconds = 0;
    this.launchAssistElapsed = 0;
    this.launchAssistGainMps = 0;
    this.statusEffects.clear();
    for (const tire of this.tires) {
      tire.angle = 0;
      tire.skidding = false;
      tire.lateralSpeed = 0;
      tire.slipSpeedMps = 0;
      tire.wheelSurfaceSpeedMps = 0;
      tire.slip = 0;
      tire.heat = 0;
      tire.spinning = false;
      tire.lateralForceN = 0;
      tire.gripUtilization = 0;
    }
  }
  get fastDrifting() {
    return this.driftDirection !== 0;
  }

  private prepareDrift(body: Body, input: Controls) {
    const speed = magnitude(body.velocity);
    const forwardSpeed = dot(body.velocity, rotate(v(1, 0), body.angle));
    const drift = this.preset.drift;
    if (
      this.fastDrifting &&
      (!input.action ||
        Math.abs(input.steer) <= 0.2 ||
        speed < drift.entrySpeedMps * 0.65 ||
        input.throttle <= 0.5)
    )
      this.driftDirection = 0;
    if (
      !this.fastDrifting &&
      input.action &&
      Math.abs(input.steer) > 0.2 &&
      forwardSpeed > drift.entrySpeedMps &&
      input.throttle > 0.5
    ) {
      this.driftDirection = Math.sign(input.steer);
      this.statusEffects.remove('boost');
    }
    this.driftStart = this.fastDrifting
      ? {
          position: { ...body.position },
          velocity: { ...body.velocity },
          angle: body.angle,
          spin: body.spin,
        }
      : null;
  }

  tick(body: Body, input: Controls, dt: number, engineRpm?: number | null) {
    this.prepareDrift(body, input);
    const handlingInput = this.fastDrifting ? { ...input, action: false } : input;
    this.tickForces(body, handlingInput, dt, engineRpm);
  }

  private tickForces(body: Body, input: Controls, dt: number, engineRpm?: number | null) {
    const wasBurnout = this.burnout;
    const chargedLaunch = this.boostReady && !!input.boost && !this.boostUsed;
    const braking = input.action || (input.brake ?? 0) > 0.5;
    if (!input.boost) this.boostUsed = false;
    if (input.boost && input.throttle > 0.5 && !braking && !this.fastDrifting) {
      if (!this.boostUsed) {
        this.boostUsed = true;
        this.statusEffects.apply(
          'boost',
          boostStatusEffect(
            this.preset.driveBoost.gainMps,
            Math.min(this.preset.driveBoost.durationSeconds, boostDurationSeconds),
          ),
        );
      }
    } else this.statusEffects.remove('boost');
    this.burnout = braking && input.throttle > 0.5 && magnitude(body.velocity) < 1.2;
    if (this.burnout) {
      this.burnoutSeconds += dt;
      this.boostChargeSeconds = input.boost && !this.boostUsed ? this.boostChargeSeconds + dt : 0;
      const ramp = Math.max(0.1, this.preset.launch.burnoutRampSeconds);
      this.boostCharge = clamp(this.boostChargeSeconds / ramp, 0, 1);
      this.boostReady = this.boostChargeSeconds >= ramp && this.burnoutSeconds >= ramp;
      // Sound may be unavailable in an embedding page; keep the launch
      // mechanics usable with a conservative time-based rev estimate.
      const rpm = Math.max(
        engineRpm ?? 0,
        this.preset.launch.minRpm * Math.min(1, this.burnoutSeconds / 0.9),
      );
      this.launchPeakRpm = Math.max(this.launchPeakRpm, rpm);
    } else {
      if (wasBurnout && !braking && input.throttle > 0.5) {
        if (this.burnoutSeconds >= 0.25 && this.launchPeakRpm >= this.preset.launch.minRpm) {
          this.launchAssistGainMps = chargedLaunch
            ? this.preset.launch.boostedBoostMps
            : this.preset.launch.boostMps;
          this.launchAssistElapsed = 0;
        }
        this.launchSpinSeconds = chargedLaunch ? this.preset.launch.chargedSpinSeconds : 0.4;
      } else {
        this.launchSpinSeconds = Math.max(0, this.launchSpinSeconds - dt);
      }
      this.burnoutSeconds = 0;
      this.launchPeakRpm = 0;
      this.boostChargeSeconds = 0;
      this.boostCharge = 0;
      this.boostReady = false;
    }
    const forward = rotate(v(1, 0), body.angle);
    // A launch adds a brief, smooth push while the driver stays on the gas.
    // The half-sine pulse integrates to the preset's speed budget, without
    // changing velocity in a single frame or pushing through a held brake.
    const assistDuration = Math.max(0.1, this.preset.launch.assistDurationSeconds);
    if (this.launchAssistGainMps > 0 && input.throttle > 0.5 && !braking) {
      const midpoint = Math.min(assistDuration, this.launchAssistElapsed + dt * 0.5);
      const pulse = Math.sin((Math.PI * midpoint) / assistDuration);
      body.push(
        times(
          forward,
          (body.mass * this.launchAssistGainMps * Math.PI * pulse) / (2 * assistDuration),
        ),
      );
      this.launchAssistElapsed += dt;
      if (this.launchAssistElapsed >= assistDuration) this.launchAssistGainMps = 0;
    } else {
      this.launchAssistGainMps = 0;
    }
    const boostAcceleration = this.statusEffects.bonus(
      'forwardAccelerationMps2',
      undefined,
      this.tires.length,
      dt * 0.5,
    );
    if (boostAcceleration > 0 && input.throttle > 0.5 && !braking)
      body.push(times(forward, body.mass * boostAcceleration));
    const side = v(-forward.y, forward.x);
    const speed = magnitude(body.velocity);
    const alongBody = dot(body.velocity, forward);
    const acrossBody = dot(body.velocity, side);
    // Project actual velocity change onto the car's forward axis. Differencing
    // body-relative speed would treat yaw itself as braking, throwing load onto
    // the front axle during a fast turn and making the rear break away.
    const measuredAcceleration =
      this.previousVelocity === null
        ? 0
        : clamp(
            dot(minus(body.velocity, this.previousVelocity), forward) / Math.max(dt, 1e-4),
            -16,
            16,
          );
    this.previousVelocity = { ...body.velocity };
    this.longitudinalAcceleration +=
      (measuredAcceleration - this.longitudinalAcceleration) * (1 - Math.exp(-dt / 0.12));
    const staticFront = this.preset.frontWeightFraction ?? 0.5;
    this.frontLoadFraction = clamp(staticFront - this.longitudinalAcceleration * 0.012, 0.34, 0.68);
    this.slideAngleRad = Math.atan2(acrossBody, Math.max(2, Math.abs(alongBody)));
    const steering = Math.abs(input.steer);
    const donutInput =
      input.throttle > 0.5 && steering > 0.8 && !input.action && !this.fastDrifting;
    if (this.donuting) {
      if (!donutInput || Math.sign(input.steer) !== this.donutDirection) {
        this.donuting = false;
        this.donutDirection = 0;
      }
    } else if (donutInput && speed < 4.5) {
      this.donuting = true;
      this.donutDirection = Math.sign(input.steer);
    }
    this.drifting = this.fastDrifting || this.donuting;
    this.countersteering = this.fastDrifting && input.steer * this.driftDirection < 0;
    if (!this.drifting && !input.action && speed > 4 && alongBody > 0) {
      const excessSlip = clamp(Math.abs(this.slideAngleRad) - 0.05, 0, 0.8);
      body.spin += Math.sign(this.slideAngleRad) * excessSlip * 40 * dt;
    }
    const reversing = input.throttle < 0 && dot(body.velocity, forward) <= 0;
    // The regular handbrake must overpower the motor when both are held.
    const driveFraction = (input.action ? 0.18 : 1) * (1 - clamp(input.brake ?? 0, 0, 1));
    body.push(
      times(
        forward,
        input.throttle *
          driveFraction *
          this.engineForce *
          this.statusEffects.factor('driveForce', undefined, this.tires.length) *
          (reversing ? this.preset.reversePowerRatio : 1),
      ),
    );

    // A keyboard press is full lock. At speed, cap that lock to a cornering
    // radius the tires can actually follow; otherwise the nose yaws while
    // velocity keeps going straight and the car feels like it has no grip.
    // Do not open the steering lock immediately as a hard corner scrubs speed.
    this.steeringReferenceSpeed = input.steer
      ? Math.max(speed, this.steeringReferenceSpeed - 8 * dt)
      : speed;
    const corneringAngle = Math.atan(
      (this.preset.geometry.wheelbaseM * this.preset.corneringAccelerationMps2) /
        (this.steeringReferenceSpeed ** 2 + 16),
    );
    const targetAngle =
      input.steer *
      (this.donuting
        ? this.preset.maxSteerAngleRad
        : Math.min(this.preset.maxSteerAngleRad, corneringAngle));
    this.steeringAngle +=
      (targetAngle - this.steeringAngle) * (1 - Math.exp(-dt / (input.steer ? 0.06 : 0.04)));
    for (const [index, tire] of this.tires.entries()) {
      tire.angle = tire.front ? this.steeringAngle : 0;
      const point = body.world(tire.local);
      const velocity = body.velocityAt(point);
      const heading = body.angle + tire.angle;
      const rolling = v(Math.cos(heading), Math.sin(heading));
      const lateral = v(-rolling.y, rolling.x);
      const along = dot(velocity, rolling);
      const across = dot(velocity, lateral);
      tire.lateralSpeed = Math.abs(across);
      tire.spinning = !tire.front && (this.burnout || this.launchSpinSeconds > 0 || this.donuting);
      const lockSlip = !tire.front && input.action ? Math.abs(along) * 0.65 : 0;
      const spinSpeed = this.burnout
        ? 5.2 *
          (0.3 +
            0.7 *
              clamp(
                this.burnoutSeconds / Math.max(0.1, this.preset.launch.burnoutRampSeconds),
                0,
                1,
              )) *
          (input.boost ? 1.6 : 1)
        : 5.2;
      tire.wheelSurfaceSpeedMps = tire.spinning
        ? along + spinSpeed
        : !tire.front && input.action
          ? along * 0.35
          : along;
      tire.slipSpeedMps = Math.max(
        tire.lateralSpeed,
        lockSlip,
        Math.abs(tire.wheelSurfaceSpeedMps - along),
      );
      tire.slip = clamp((tire.slipSpeedMps - 0.45) / 4.8, 0, 1);
      const heatTarget = clamp((tire.slipSpeedMps - 0.4) / 5.2, 0, 1);
      const heatResponse = heatTarget > tire.heat ? 0.65 : 2.2;
      tire.heat += (heatTarget - tire.heat) * (1 - Math.exp(-dt / heatResponse));
      const axleLoad = tire.front ? this.frontLoadFraction : 1 - this.frontLoadFraction;
      const baselineLoad = tire.front ? staticFront : 1 - staticFront;
      const loadScale = clamp(axleLoad / baselineLoad, 0.65, 1.35);
      const gripLoss = !tire.front && this.donuting ? 0.5 : 1;
      const heatGrip = 1 - tire.heat * (tire.front ? 0.06 : 0.12);
      const lateralGrip = gripLoss * heatGrip * this.statusEffects.factor('grip', index);
      const lateralDrag =
        this.lateralResistance * (1 + Math.min(speed, 40) / 18) * loadScale * lateralGrip;
      const maxLateralForce =
        body.mass * this.preset.corneringAccelerationMps2 * axleLoad * 0.5 * lateralGrip;
      const desiredLateral = -lateralDrag * across;
      const lateralForce = clamp(desiredLateral, -maxLateralForce, maxLateralForce);
      tire.lateralForceN = lateralForce;
      tire.gripUtilization = Math.abs(desiredLateral) / Math.max(1, maxLateralForce);
      const saturated = Math.abs(desiredLateral) > maxLateralForce * 0.92;
      const skidThreshold = tire.skidding ? 1.2 : 1.8;
      tire.skidding =
        tire.spinning ||
        (tire.slipSpeedMps > skidThreshold &&
          (saturated || tire.lateralSpeed > (tire.front ? 2.8 : 2.1) || lockSlip > 2.4));
      const rollingDrag =
        this.rollingResistance * (!tire.front && input.action ? 1 + this.handbrakeStrength * 7 : 1);
      body.push(plus(times(rolling, -rollingDrag * along), times(lateral, lateralForce)), point);
    }
  }

  slow(body: Body, input: Controls, dt: number) {
    const deceleration =
      (input.throttle === 0 ? this.preset.coastDecelerationMps2 : 0) +
      (input.action ? this.preset.handbrakeDecelerationMps2 : 0);
    const speed = magnitude(body.velocity);
    if (speed === 0) return;
    if (deceleration)
      body.velocity = times(body.velocity, Math.max(0, speed - deceleration * dt) / speed);
    const serviceBrake = clamp(input.brake ?? 0, 0, 1);
    if (!serviceBrake) return;
    const forward = v(Math.cos(body.angle), Math.sin(body.angle));
    const longitudinalSpeed = dot(body.velocity, forward);
    const reduction = Math.min(
      Math.abs(longitudinalSpeed),
      serviceBrake *
        serviceBrakeDeceleration(this.preset) *
        Math.max(0.35, this.statusEffects.factor('grip', undefined, this.tires.length)) *
        dt,
    );
    body.velocity = minus(body.velocity, times(forward, Math.sign(longitudinalSpeed) * reduction));
  }

  finishDrift(body: Body, input: Controls, dt: number) {
    const before = this.driftStart;
    if (!this.fastDrifting || !before) return;
    const speed = magnitude(before.velocity);
    const speedFactor = clamp(speed / 12, 0.55, 1.2);
    const targetYaw =
      this.driftDirection * (0.92 + 0.24 * speedFactor) + clamp(input.steer, -1, 1) * 0.47;
    body.spin = before.spin + (targetYaw - before.spin) * (1 - Math.exp(-12 * dt));
    body.angle = before.angle + body.spin * dt;

    // The ordinary forces still provide acceleration. The drift keeps its
    // arc and a small speed floor while throttle, steering, and Space are held.
    const baseSpeed = magnitude(body.velocity);
    const driftSpeed = Math.max(baseSpeed, speed - 0.5 * dt);
    const heading = Math.atan2(before.velocity.y, before.velocity.x);
    const desired = body.angle - this.driftDirection * this.preset.drift.slipAngleRad;
    const correction = clamp(
      wrappedAngle(desired - heading) * (1 - Math.exp(-7 * dt)),
      -3.5 * dt,
      3.5 * dt,
    );
    const nextHeading = heading + correction;
    body.velocity = v(Math.cos(nextHeading) * driftSpeed, Math.sin(nextHeading) * driftSpeed);
    body.position = plus(before.position, times(body.velocity, dt));

    this.slideAngleRad = wrappedAngle(nextHeading - body.angle);
    for (const tire of this.tires) {
      if (tire.front) continue;
      tire.skidding = true;
      tire.lateralSpeed = driftSpeed * Math.sin(this.preset.drift.slipAngleRad);
      tire.slipSpeedMps = Math.max(tire.slipSpeedMps, tire.lateralSpeed);
      tire.slip = clamp(tire.slipSpeedMps / 4, 0, 1);
      tire.heat += (0.8 - tire.heat) * (1 - Math.exp(-2 * dt));
      tire.gripUtilization = Math.max(tire.gripUtilization, 1);
    }
  }

  /** Let ordinary driving follow the nose promptly, while handbrake slides keep their own momentum. */
  arcadeAssist(body: Body, input: Controls, dt: number) {
    const speed = magnitude(body.velocity);
    const { speed: circleSpeed, radius: circleRadius } = donutCircle(this.preset);
    if (this.donuting) {
      const targetSpeed =
        circleSpeed * this.statusEffects.factor('speed', undefined, this.tires.length);
      const heading = Math.atan2(body.velocity.y, body.velocity.x);
      const targetHeading = body.angle - this.donutDirection * 0.22;
      const headingError = Math.atan2(
        Math.sin(targetHeading - heading),
        Math.cos(targetHeading - heading),
      );
      const turn = headingError * (1 - Math.exp(-dt / 0.11));
      const nextSpeed = speed + (targetSpeed - speed) * (1 - Math.exp(-dt / 0.28));
      body.velocity = times(v(Math.cos(heading + turn), Math.sin(heading + turn)), nextSpeed);
      body.spin = (this.donutDirection * nextSpeed) / circleRadius;
      return;
    }
    const forward = rotate(v(1, 0), body.angle);
    const signedSpeed = dot(body.velocity, forward);
    if (signedSpeed < -0.35 && input.throttle < 0 && !input.action) {
      // Use the same centerline turn radius as a full-lock donut. Reverse
      // steering changes the yaw direction, but does not tighten the circle.
      const reverseLimit = this.preset.maxReverseSpeedMps ?? 7;
      if (speed > reverseLimit) body.velocity = times(body.velocity, reverseLimit / speed);
      const targetSpin = (-input.steer * Math.min(speed, reverseLimit)) / circleRadius;
      body.spin = targetSpin;
      const backward = times(forward, -1);
      const error = Math.atan2(cross(backward, body.velocity), dot(backward, body.velocity));
      body.velocity = rotate(body.velocity, -clamp(error, -0.45, 0.45) * (1 - Math.exp(-5 * dt)));
      return;
    }
    if (speed < 2 || this.drifting || input.action) return;
    if (dot(body.velocity, forward) <= 0) return;
    const headingError = Math.atan2(cross(forward, body.velocity), dot(forward, body.velocity));
    const followRate =
      clamp((speed - 2) / 10, 0, 1) *
      (input.steer ? 4.5 : 6) *
      this.statusEffects.factor('grip', undefined, this.tires.length);
    const correction = -clamp(headingError, -0.55, 0.55) * (1 - Math.exp(-followRate * dt));
    body.velocity = rotate(body.velocity, correction);
    if (!input.steer) body.spin *= Math.exp(-4.5 * dt);
  }
}

export class Ship {
  headAngle = 0;
  appliedForce = v();
  readonly craft = v(4, 0);
  readonly counterweight = v(-2, 0);
  readonly radius = 0.9;

  captureState() {
    return cloneState({
      headAngle: this.headAngle,
      appliedForce: this.appliedForce,
      craft: this.craft,
      counterweight: this.counterweight,
      radius: this.radius,
    });
  }

  restoreState(state: ReturnType<Ship['captureState']>) {
    const restored = cloneState(state);
    this.headAngle = restored.headAngle;
    this.appliedForce = restored.appliedForce;
    Object.assign(this, {
      craft: restored.craft,
      counterweight: restored.counterweight,
      radius: restored.radius,
    });
  }

  reset() {
    this.headAngle = 0;
    this.appliedForce = v();
  }
  tick(body: Body, input: Controls, dt: number) {
    this.headAngle += input.steer * 2.5 * dt;
    const throttle = input.throttle || (input.action ? 1 : 0);
    const strength = throttle * 5000 * (input.action ? 2 : 1);
    this.appliedForce = rotate(v(strength, 0), this.headAngle);
    body.push(rotate(this.appliedForce, body.angle), body.world(this.craft));
    body.push(times(body.velocity, -body.mass * 0.12));
    body.spin *= Math.exp(-0.35 * dt);
  }
}

export type SimulationState = {
  at: number;
  preset: VehiclePreset;
  simulation: {
    mode: VehicleMode;
    gravity: boolean;
    barrier: boolean;
    paused: boolean;
    lastInput: Controls;
    brickForce: { local: Vec2; force: Vec2 } | null;
  };
  body: ReturnType<Body['captureState']>;
  car: ReturnType<Car['captureState']>;
  ship: ReturnType<Ship['captureState']>;
};

export class Simulation {
  readonly body = new Body();
  readonly car = new Car();
  readonly ship = new Ship();
  mode: VehicleMode = 'car';
  gravity = false;
  barrier = false;
  paused = false;
  lastInput: Controls = { throttle: 0, steer: 0, action: false };
  brickForce: { local: Vec2; force: Vec2 } | null = null;

  /** An in-memory checkpoint of every mutable physics field, including forces and burn state. */
  captureState(): SimulationState {
    return {
      at: performance.now(),
      preset: cloneState(this.car.preset),
      simulation: cloneState({
        mode: this.mode,
        gravity: this.gravity,
        barrier: this.barrier,
        paused: this.paused,
        lastInput: this.lastInput,
        brickForce: this.brickForce,
      }),
      body: this.body.captureState(),
      car: this.car.captureState(),
      ship: this.ship.captureState(),
    };
  }

  restoreState(state: SimulationState) {
    const copy = cloneState(state);
    this.setPreset(copy.preset);
    this.body.restoreState(copy.body);
    this.car.restoreState(copy.car);
    this.ship.restoreState(copy.ship);
    this.mode = copy.simulation.mode;
    this.gravity = copy.simulation.gravity;
    this.barrier = copy.simulation.barrier;
    this.paused = copy.simulation.paused;
    this.lastInput = copy.simulation.lastInput;
    this.brickForce = copy.simulation.brickForce;
    const shift = performance.now() - copy.at;
    if (this.car.explodedAt !== null) this.car.explodedAt += shift;
    if (Number.isFinite(this.car.lastBlastEmission)) this.car.lastBlastEmission += shift;
  }

  setPreset(preset: VehiclePreset) {
    this.car.configure(preset);
    if (this.mode === 'car') {
      this.body.mass = preset.massKg;
      this.body.inertia =
        (preset.massKg * (preset.geometry.lengthM ** 2 + preset.geometry.widthM ** 2)) / 12;
    }
  }

  setMode(mode: VehicleMode) {
    this.mode = mode;
    this.body.mass = mode === 'car' ? this.car.preset.massKg : 1000;
    this.body.inertia =
      mode === 'ship'
        ? this.body.mass *
          ((1 / 3) * (1.8 ** 2 / 18 + 0.8 ** 2 / 6 + 4 ** 2) + (2 / 3) * (0.9 ** 2 / 2 + 2 ** 2))
        : (this.body.mass *
            (this.car.preset.geometry.lengthM ** 2 + this.car.preset.geometry.widthM ** 2)) /
          12;
    this.car.reset();
    this.ship.reset();
    this.brickForce = null;
  }
  reset() {
    this.body.reset();
    this.car.reset();
    this.ship.reset();
    this.brickForce = null;
    this.lastInput = { throttle: 0, steer: 0, action: false };
  }
  /** Stop and clear wheel/boost state without moving or rotating the vehicle. */
  resetAtCurrentPose() {
    const position = { ...this.body.position },
      angle = this.body.angle;
    this.reset();
    this.body.position = position;
    this.body.angle = angle;
  }
  tick(input: Controls, dt: number, engineRpm?: number | null) {
    if (this.paused) return;
    if (this.mode === 'car' && this.car.explodedAt !== null) {
      this.body.velocity = v();
      this.body.spin = 0;
      this.lastInput = { throttle: 0, steer: 0, action: false, boost: false };
      return;
    }
    this.lastInput = { ...input };
    const body = this.body;
    const previousPosition = { ...body.position };
    if (this.gravity) {
      const drag = (body.mass * 3) / 30;
      body.push(v(-drag * body.velocity.x, -body.mass * 3 - drag * body.velocity.y));
    }
    if (this.mode === 'car') this.car.tick(body, input, dt, engineRpm);
    if (this.mode === 'ship') {
      const before = body.angle;
      this.ship.tick(body, input, dt);
      body.tick(dt);
      this.ship.headAngle -= body.angle - before;
      return;
    }
    if (this.mode === 'brick' && this.brickForce) {
      body.push(this.brickForce.force, body.world(this.brickForce.local));
    }
    body.tick(dt);
    if (this.mode === 'car') {
      const handlingInput = this.car.fastDrifting ? { ...input, action: false } : input;
      this.car.slow(body, handlingInput, dt);
      if (this.car.fastDrifting) this.car.finishDrift(body, input, dt);
      else this.car.arcadeAssist(body, handlingInput, dt);
      const speedFactor = this.car.statusEffects.factor('speed', undefined, this.car.tires.length);
      if (speedFactor < 1)
        body.velocity = times(body.velocity, Math.exp(-5 * (1 - speedFactor) * dt));
      this.car.statusEffects.advance(magnitude(minus(body.position, previousPosition)), dt);
    }
  }
  contain(bounds: { left: number; right: number; bottom: number; top: number }) {
    const body = this.body;
    const halfLength = this.mode === 'car' ? this.car.preset.geometry.lengthM / 2 : 2;
    const halfWidth = this.mode === 'car' ? this.car.preset.geometry.widthM / 2 : 1;
    const points =
      this.mode === 'ship'
        ? [v(1.2, 0), v(-0.6, -0.8), v(-0.6, 0.8)].map((p) =>
            body.world(plus(this.ship.craft, rotate(p, this.ship.headAngle))),
          )
        : [
            v(-halfLength, -halfWidth),
            v(halfLength, -halfWidth),
            v(halfLength, halfWidth),
            v(-halfLength, halfWidth),
          ].map((p) => body.world(p));
    if (this.mode === 'ship') points.push(body.world(this.ship.counterweight));
    const edges: [Vec2, number][] = [
      [v(1), bounds.left],
      [v(-1), -bounds.right],
      [v(0, 1), bounds.bottom],
      [v(0, -1), -bounds.top],
    ];
    for (let pass = 0; pass < 4; pass++)
      for (const [normal, plane] of edges) {
        const projected = points.map(
          (point) => dot(point, normal) - (this.mode === 'ship' ? this.ship.radius : 0),
        );
        const low = Math.min(...projected);
        const depth = plane - low;
        if (depth < -1e-8) continue;
        const at = points[projected.indexOf(low)];
        const correction = times(normal, Math.max(0, depth));
        body.position = plus(body.position, correction);
        for (const point of points) {
          point.x += correction.x;
          point.y += correction.y;
        }
        const contact = plus(at, times(normal, this.mode === 'ship' ? -this.ship.radius : 0));
        const normalSpeed = dot(body.velocityAt(contact), normal);
        if (normalSpeed >= 0) continue;
        const arm = cross(minus(contact, body.position), normal);
        const inverseMass = 1 / body.mass + (arm * arm) / body.inertia;
        body.impulse(
          times(normal, (-(1 + (normalSpeed < -0.5 ? 0.55 : 0)) * normalSpeed) / inverseMass),
          contact,
        );
      }
  }
}
