import { cloneState } from '../state/clone-state';

export const debrisKinds = Object.freeze(['paper', 'leaf'] as const);
export type DebrisKind = (typeof debrisKinds)[number];
export const debrisAnchors = Object.freeze([
  'center',
  'top',
  'top-right',
  'right',
  'bottom-right',
  'bottom',
  'bottom-left',
  'left',
  'top-left',
  'fill',
] as const);
export type DebrisAnchor = (typeof debrisAnchors)[number];
export type DebrisVector = { x: number; y: number };
export type DebrisBounds = DebrisVector & { width: number; height: number };
export type DebrisOptions = {
  amount?: number;
  kinds?: readonly DebrisKind[];
  anchor?: DebrisAnchor;
  /** Scatter radius in scene pixels; fill uses the element's complete bounds. */
  spread?: number;
  seed?: number;
  /** Ambient air velocity in scene pixels/second. Vehicle wakes are added automatically. */
  wind?: DebrisVector;
  /** Optional debris tint, otherwise each material uses its own natural palette. */
  color?: string;
};
export type DebrisParticle = {
  kind: DebrisKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  spin: number;
  tilt: number;
  fold: number;
  /** Independent sheet curvature and torsion, in radians; separate from whole-body tumble. */
  curlX: number;
  curlY: number;
  twist: number;
  curlVelocityX: number;
  curlVelocityY: number;
  twistVelocity: number;
  size: number;
  seed: number;
  color: string;
  age: number;
  opacity: number;
};
export type DebrisVehicle = DebrisVector & {
  vx: number;
  vy: number;
  angle: number;
  length: number;
  width: number;
};
export type DebrisHandle = {
  readonly id: string;
  reset(): void;
  gust(velocity: DebrisVector): void;
  dispose(): void;
};
type Resolved = Required<DebrisOptions>;
type Group = {
  options: Resolved;
  bounds: DebrisBounds;
  particles: DebrisParticle[];
  gust: DebrisVector;
  gustAge: number;
};
type Vortex = DebrisVector & {
  vx: number;
  vy: number;
  strength: number;
  radius: number;
  age: number;
};
const hash = (a: number, b: number) => {
  let n = Math.imul(a + 31, 374761393) ^ Math.imul(b + 17, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Continuous seeded gusts: correlated in time/space, never per-frame randomness. */
function noise(x: number, seed: number) {
  const cell = Math.floor(x),
    t = x - cell;
  return mix(hash(cell, seed), hash(cell + 1, seed), t * t * (3 - 2 * t)) * 2 - 1;
}
const profiles: Record<
  DebrisKind,
  {
    size: [number, number];
    response: number;
    threshold: number;
    lift: number;
    gravity: number;
    friction: number;
    colors: readonly string[];
  }
> = {
  paper: {
    size: [15, 24],
    response: 3.8,
    threshold: 28,
    lift: 1.6,
    gravity: 52,
    friction: 4,
    colors: ['#f2efe4', '#e4e5dc', '#e8dfc8', '#d8e2e2'],
  },
  leaf: {
    size: [12, 21],
    response: 3.4,
    threshold: 32,
    lift: 1.4,
    gravity: 65,
    friction: 4.5,
    colors: ['#91824e', '#927146', '#707c4e', '#9c7552'],
  },
};
export function validateDebrisOptions(value: DebrisOptions = {}): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('Debris options must be an object');
  for (const key of Object.keys(value))
    if (!['amount', 'kinds', 'anchor', 'spread', 'seed', 'wind', 'color'].includes(key))
      throw new RangeError(`Unknown debris option: ${key}`);
  const bounded = (
    key: 'amount' | 'spread' | 'seed',
    min: number,
    max: number,
    integer = false,
  ) => {
    const n = value[key];
    if (
      n !== undefined &&
      (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
    )
      throw new RangeError(
        `debris.${key} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`,
      );
  };
  bounded('amount', 0, 600, true);
  bounded('spread', 0, 2000);
  bounded('seed', -2147483648, 2147483647, true);
  if (value.anchor !== undefined && !debrisAnchors.includes(value.anchor))
    throw new RangeError('Unknown debris anchor');
  if (
    value.kinds !== undefined &&
    (!Array.isArray(value.kinds) ||
      !value.kinds.length ||
      value.kinds.some((kind) => !debrisKinds.includes(kind)))
  )
    throw new RangeError('Choose at least one supported debris kind');
  if (
    value.wind !== undefined &&
    (!value.wind ||
      typeof value.wind !== 'object' ||
      !Number.isFinite(value.wind.x) ||
      !Number.isFinite(value.wind.y) ||
      Math.hypot(value.wind.x, value.wind.y) > 500)
  )
    throw new RangeError('Debris wind must be a finite vector up to 500 pixels/second');
  if (value.color !== undefined && !/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(value.color))
    throw new RangeError('Debris color must be a 3 or 6 digit hex color');
}
function initial(bounds: DebrisBounds, options: Resolved) {
  const anchor = options.anchor;
  const ax =
    anchor.includes('left') || anchor === 'left'
      ? 0
      : anchor.includes('right') || anchor === 'right'
        ? 1
        : 0.5;
  const ay =
    anchor.includes('top') || anchor === 'top'
      ? 0
      : anchor.includes('bottom') || anchor === 'bottom'
        ? 1
        : 0.5;
  return Array.from({ length: options.amount }, (_, i): DebrisParticle => {
    const seed = (Math.imul(options.seed, 31) + i * 977) | 0;
    const kind = options.kinds[i % options.kinds.length];
    const p = profiles[kind];
    const direction = hash(seed, 7) * Math.PI * 2,
      radius = Math.sqrt(hash(seed, 11)) * options.spread;
    const particle: DebrisParticle = {
      kind,
      x:
        bounds.x +
        (anchor === 'fill'
          ? hash(seed, 13) * bounds.width
          : bounds.width * ax + Math.cos(direction) * radius),
      y:
        bounds.y +
        (anchor === 'fill'
          ? hash(seed, 17) * bounds.height
          : bounds.height * ay + Math.sin(direction) * radius),
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: hash(seed, 19) * Math.PI * 2,
      spin: 0,
      tilt: 0,
      fold: 0.05 + hash(seed, 23) * 0.18,
      curlX: 0.35 + hash(seed, 41) * 0.4,
      curlY: 0.1 + hash(seed, 43) * 0.35,
      twist: (hash(seed, 47) - 0.5) * 0.4,
      curlVelocityX: 0,
      curlVelocityY: 0,
      twistVelocity: 0,
      size: mix(p.size[0], p.size[1], hash(seed, 29)),
      seed,
      color: options.color || p.colors[Math.floor(hash(seed, 31) * p.colors.length)],
      age: 0,
      opacity: 1,
    };
    return particle;
  });
}
/** One bounded scene-pixel simulation, shared by the page and canvas worlds. No DOM or rendering. */
export class Debris {
  private groups = new Map<string, Group>();
  private vortices: Vortex[] = [];
  private serial = 0;
  private time = 0;
  private wakeClock = 0;
  private collection: DebrisParticle[] = [];
  get particles(): readonly DebrisParticle[] {
    return this.collection;
  }
  get count() {
    return this.collection.length;
  }
  get managedBytes() {
    return this.count * 216 + this.vortices.length * 64;
  }
  private collect() {
    this.collection = [...this.groups.values()].flatMap((group) => group.particles);
  }
  scatter(bounds: DebrisBounds, options: DebrisOptions = {}): DebrisHandle {
    validateDebrisOptions(options);
    if (
      [bounds.x, bounds.y, bounds.width, bounds.height].some((n) => !Number.isFinite(n)) ||
      bounds.width < 0 ||
      bounds.height < 0
    )
      throw new RangeError('Debris bounds must be finite and non-negative');
    const resolved: Resolved = {
      amount: options.amount ?? 30,
      anchor: options.anchor ?? 'center',
      kinds: [...new Set(options.kinds ?? debrisKinds)],
      seed: options.seed ?? 31,
      spread:
        options.spread ??
        Math.max(60, Math.min(200, Math.sqrt(bounds.width * bounds.height) * 0.4)),
      wind: { ...(options.wind ?? { x: 7, y: -2 }) },
      color: options.color ?? '',
    };
    if (this.count + resolved.amount > 3000)
      throw new RangeError('Scene debris budget is 3000 particles');
    const id = `debris-${++this.serial}`;
    this.groups.set(id, {
      bounds: { ...bounds },
      options: resolved,
      particles: initial(bounds, resolved),
      gust: { x: 0, y: 0 },
      gustAge: 0,
    });
    this.collect();
    return this.handle(id);
  }
  get(id: string): DebrisHandle | null {
    return this.groups.has(id) ? this.handle(id) : null;
  }
  private handle(id: string): DebrisHandle {
    return {
      id,
      reset: () => {
        const group = this.groups.get(id);
        if (group) {
          group.particles = initial(group.bounds, group.options);
          group.gust = { x: 0, y: 0 };
          this.collect();
        }
      },
      gust: (velocity) => {
        if (
          !Number.isFinite(velocity.x) ||
          !Number.isFinite(velocity.y) ||
          Math.hypot(velocity.x, velocity.y) > 500
        )
          throw new RangeError('Gust velocity must be finite and at most 500 pixels/second');
        const group = this.groups.get(id);
        if (group) {
          group.gust = { ...velocity };
          group.gustAge = 0;
        }
      },
      dispose: () => {
        this.groups.delete(id);
        this.collect();
      },
    };
  }
  reset() {
    this.vortices = [];
    this.time = 0;
    this.wakeClock = 0;
    for (const group of this.groups.values()) {
      group.particles = initial(group.bounds, group.options);
      group.gust = { x: 0, y: 0 };
      group.gustAge = 0;
    }
    this.collect();
  }
  clear() {
    this.groups.clear();
    this.vortices = [];
    this.collection = [];
  }
  captureState() {
    return cloneState({
      groups: this.groups,
      vortices: this.vortices,
      serial: this.serial,
      time: this.time,
      wakeClock: this.wakeClock,
    });
  }
  restoreState(state: ReturnType<Debris['captureState']>) {
    const copy = cloneState(state);
    this.groups = copy.groups;
    this.vortices = copy.vortices;
    this.serial = Math.max(this.serial, copy.serial);
    this.time = copy.time;
    this.wakeClock = copy.wakeClock;
    this.collect();
  }
  step(
    seconds: number,
    vehicles: readonly DebrisVehicle[] = [],
    viewport?: DebrisBounds,
    walls: readonly DebrisBounds[] = [],
  ) {
    if (!this.count || seconds <= 0) return;
    const steps = Math.max(1, Math.ceil(Math.min(0.1, seconds) * 120));
    for (let i = 0; i < steps; i++)
      this.integrate(Math.min(0.1, seconds) / steps, vehicles, viewport, walls);
  }
  private airAt(
    x: number,
    y: number,
    group: Group,
    envelope: number,
    vehicles: readonly DebrisVehicle[],
  ): DebrisVector {
    const gust = 1 + noise(this.time * 0.27 + x * 0.0007, group.options.seed) * 0.55;
    let ax = group.options.wind.x * gust + group.gust.x * envelope;
    let ay = group.options.wind.y * gust + group.gust.y * envelope;
    ax += noise(this.time * 0.5 + y * 0.002, group.options.seed + 19) * 5;
    ay += noise(this.time * 0.4 + x * 0.002, group.options.seed + 31) * 5;
    for (const car of vehicles) {
      const dx = x - car.x,
        dy = y - car.y,
        speed = Math.hypot(car.vx, car.vy);
      if (speed < 3 || Math.abs(dx) > car.length + 100 || Math.abs(dy) > car.length + 100) continue;
      const angle = car.angle,
        cos = Math.cos(angle),
        sin = Math.sin(angle);
      const forward = dx * cos + dy * sin,
        side = -dx * sin + dy * cos;
      const longitudinal = Math.max(0, 1 - Math.abs(forward) / (car.length * 0.75 + 40));
      const lateral = Math.max(0, 1 - Math.abs(side) / (car.width * 0.7 + 55));
      const pressure = longitudinal * lateral;
      const sign = side >= 0 ? 1 : -1;
      ax += (car.vx * 0.22 - sin * speed * 0.36 * sign) * pressure;
      ay += (car.vy * 0.22 + cos * speed * 0.36 * sign) * pressure;
    }
    for (const vortex of this.vortices) {
      const dx = x - vortex.x,
        dy = y - vortex.y,
        d2 = dx * dx + dy * dy;
      if (d2 > vortex.radius * vortex.radius) continue;
      const falloff = (1 - d2 / (vortex.radius * vortex.radius)) ** 2 * Math.exp(-vortex.age * 2);
      const speed = (vortex.strength * falloff) / Math.max(12, Math.sqrt(d2));
      ax += -dy * speed + vortex.vx * falloff;
      ay += dx * speed + vortex.vy * falloff;
    }
    return { x: ax, y: ay };
  }
  private integrate(
    dt: number,
    vehicles: readonly DebrisVehicle[],
    viewport?: DebrisBounds,
    walls: readonly DebrisBounds[] = [],
  ) {
    this.time += dt;
    this.wakeClock += dt;
    this.vortices = this.vortices.filter((vortex) => vortex.age < 1.6);
    for (const vortex of this.vortices) {
      vortex.age += dt;
      vortex.x += vortex.vx * dt;
      vortex.y += vortex.vy * dt;
    }
    if (this.wakeClock >= 0.1) {
      this.wakeClock %= 0.1;
      for (const car of vehicles) {
        const speed = Math.hypot(car.vx, car.vy);
        if (speed < 35) continue;
        const fx = car.vx / speed,
          fy = car.vy / speed;
        for (const side of [-1, 1])
          this.vortices.push({
            x: car.x - fx * car.length * 0.45 - fy * car.width * 0.6 * side,
            y: car.y - fy * car.length * 0.45 + fx * car.width * 0.6 * side,
            vx: car.vx * 0.12,
            vy: car.vy * 0.12,
            strength: Math.min(200, speed * 0.3) * side,
            radius: Math.min(130, car.width * 1.6 + speed * 0.1),
            age: 0,
          });
      }
      if (this.vortices.length > 32) this.vortices.splice(0, this.vortices.length - 32);
    }
    for (const group of this.groups.values()) {
      group.gustAge += dt;
      const envelope = Math.exp(-group.gustAge * 1.5);
      for (const p of group.particles) {
        p.age += dt;
        if (
          viewport &&
          p.z < 0.05 &&
          Math.hypot(p.vx, p.vy) < 2 &&
          p.vz <= 0 &&
          (p.x < viewport.x - 300 ||
            p.x > viewport.x + viewport.width + 300 ||
            p.y < viewport.y - 300 ||
            p.y > viewport.y + viewport.height + 300)
        )
          continue;
        const profile = profiles[p.kind];
        const { x: ax, y: ay } = this.airAt(p.x, p.y, group, envelope, vehicles);
        const airspeed = Math.hypot(ax - p.vx, ay - p.vy);
        const airborne = p.z > 0.1 || p.vz > 0;
        const lift = Math.max(0, airspeed - profile.threshold) * profile.lift;
        if (airborne || lift > profile.gravity * 0.8) {
          p.vz += (lift - profile.gravity - p.vz * 1.8) * dt;
          p.vz = Math.min(95, p.vz);
        }
        p.z += p.vz * dt;
        if (p.z <= 0) {
          p.z = 0;
          p.vz = 0;
        }
        if (p.z > 70) {
          p.z = 70;
          p.vz = Math.min(0, p.vz);
        }
        const mobility =
          p.z > 0.1 ? 1 : Math.max(0, Math.min(0.7, (airspeed - profile.threshold * 0.5) / 70));
        p.vx += (ax - p.vx) * (1 - Math.exp(-profile.response * mobility * dt));
        p.vy += (ay - p.vy) * (1 - Math.exp(-profile.response * mobility * dt));
        if (p.z < 0.1) {
          const drag = Math.exp(-profile.friction * dt);
          p.vx *= drag;
          p.vy *= drag;
        }
        const previousX = p.x,
          previousY = p.y;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.z < 12)
          for (const wall of walls) {
            if (
              p.x < wall.x ||
              p.x > wall.x + wall.width ||
              p.y < wall.y ||
              p.y > wall.y + wall.height
            )
              continue;
            p.x = previousX;
            p.y = previousY;
            p.vx *= -0.15;
            p.vy *= -0.15;
            break;
          }
        const flutter = noise(this.time * 3.2 + p.x * 0.01, p.seed);
        const torque = (ax * Math.sin(p.angle) - ay * Math.cos(p.angle)) * 0.024;
        p.spin += (torque + flutter * airspeed * 0.02 - p.spin * (p.z > 0 ? 1.8 : 9)) * dt;
        p.angle += p.spin * dt;
        if (p.kind === 'paper') {
          // Air pressure bends the two sheet axes differently. Damped springs preserve
          // flex inertia through a tumble and release it gradually when the sheet lands.
          const pressure = Math.min(1, Math.max(0, (airspeed - 18) / 100));
          const relativeX = ax - p.vx,
            relativeY = ay - p.vy;
          const relativeSpeed = Math.max(1, Math.hypot(relativeX, relativeY));
          const along =
            (relativeX * Math.cos(p.angle) + relativeY * Math.sin(p.angle)) / relativeSpeed;
          const across =
            (-relativeX * Math.sin(p.angle) + relativeY * Math.cos(p.angle)) / relativeSpeed;
          const restingX = 0.35 + hash(p.seed, 41) * 0.4;
          const restingY = 0.1 + hash(p.seed, 43) * 0.35;
          const restingTwist = (hash(p.seed, 47) - 0.5) * 0.4;
          const targetX = restingX + pressure * (1.5 + Math.abs(along) * 1.1 + flutter * 0.7);
          const targetY = restingY + pressure * (0.5 + Math.abs(across) * 0.8 - flutter * 0.3);
          const targetTwist = restingTwist + pressure * (across * 0.9 + flutter * 0.8);
          p.curlVelocityX += ((targetX - p.curlX) * 55 - p.curlVelocityX * 9) * dt;
          p.curlVelocityY += ((targetY - p.curlY) * 38 - p.curlVelocityY * 7) * dt;
          p.twistVelocity += ((targetTwist - p.twist) * 42 - p.twistVelocity * 7.5) * dt;
          p.curlX += p.curlVelocityX * dt;
          p.curlY += p.curlVelocityY * dt;
          p.twist += p.twistVelocity * dt;
        }
        if (p.z > 0.5) {
          p.tilt += (Math.hypot(p.vx, p.vy) * 0.035 + flutter * 2.5) * dt;
          p.fold += (0.18 + Math.abs(flutter) * 0.5 - p.fold) * Math.min(1, dt * 8);
        } else {
          // A sheet can land on either side without replaying all of its flips backward.
          const flat = Math.round(p.tilt / Math.PI) * Math.PI;
          p.tilt += (flat - p.tilt) * (1 - Math.exp(-dt * 10));
          p.fold += (0.05 + hash(p.seed, 23) * 0.18 - p.fold) * Math.min(1, dt * 4);
        }
      }
    }
  }
}
