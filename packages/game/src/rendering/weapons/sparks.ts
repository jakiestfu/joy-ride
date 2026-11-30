import { dot, magnitude, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import {
  maskContainsPoint,
  maskSurfaceNormal,
  type AlphaMask,
  type MaskShape,
  type MaskRect,
} from '../../physics/vehicle/vehicle-mask';
import type { FireMask } from '../fire/fire-mask';
import {
  WebGLSparks,
  defaultElectricalSparkPalette,
  type ElectricalSparkPalette,
  type SparkRenderParticle,
} from './webgl-sparks';
import { cloneState } from '../../state/clone-state';

export type SparkImpact = {
  /** Contact, velocity, and inward-facing normal in document pixels. */
  point: Vec2;
  velocity: Vec2;
  normal: Vec2;
  /** Outward normal of the painted vehicle at the contact. */
  carNormal?: Vec2;
  /** The actual solid rectangle, when the impact is a DOM wall. */
  wall?: MaskRect;
  pixelsPerMeter: number;
};

export type SparkScene = {
  walls: readonly MaskRect[];
  car?: { mask: AlphaMask; shape: MaskShape };
};
type Spark = {
  point: Vec2;
  previous: Vec2;
  velocity: Vec2;
  plane: { origin: Vec2; normal: Vec2 } | null;
  age: number;
  life: number;
  size: number;
  kind: 0 | 1 | 2 | 3 | 4 | 5;
  seed: number;
  color?: readonly [number, number, number];
};
const maxParticles = 360;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Fast scrapes and solid impacts both shed fragments from the contact surface. */
export function sparkIntensity(impact: SparkImpact): number {
  const scale = Math.max(1, impact.pixelsPerMeter);
  const inward = Math.max(0, -dot(impact.velocity, impact.normal)) / scale;
  const tangent = minus(impact.velocity, times(impact.normal, dot(impact.velocity, impact.normal)));
  const sideways = magnitude(tangent) / scale;
  const glancing = sideways / Math.max(0.001, sideways + inward);
  const scrape =
    clamp((inward + (impact.wall ? 0.4 : 0)) / 1.8, 0, 1) *
    clamp((sideways - 0.8) / 7, 0, 1) *
    clamp(glancing / 0.65, 0, 1);
  const impactBurst = clamp((inward - 1.4) / 9, 0, 1) * (1 - glancing * 0.35);
  return Math.max(scrape, impactBurst);
}

export function sparkDeflection(impact: SparkImpact): Vec2 {
  const tangentRay = (normal: Vec2) => {
    let ray = v(-normal.y, normal.x);
    if (dot(ray, impact.velocity) < 0) ray = times(ray, -1);
    return ray;
  };
  const wallRay = tangentRay(impact.normal);
  const carRay = tangentRay(impact.carNormal ?? times(impact.normal, -1));
  const bisector = plus(wallRay, carRay);
  const length = magnitude(bisector);
  if (length < 0.001) return wallRay;
  const direction = plus(times(bisector, 1 / length), times(impact.normal, 0.12));
  return times(direction, 1 / magnitude(direction));
}

function wallContact(point: Vec2, wall: MaskRect): Vec2 {
  const x = clamp(point.x, wall.x, wall.x + wall.width);
  const y = clamp(point.y, wall.y, wall.y + wall.height);
  if (point.x !== x || point.y !== y) return v(x, y);
  const edges = [
    { distance: x - wall.x, point: v(wall.x, y) },
    { distance: wall.x + wall.width - x, point: v(wall.x + wall.width, y) },
    { distance: y - wall.y, point: v(x, wall.y) },
    { distance: wall.y + wall.height - y, point: v(x, wall.y + wall.height) },
  ];
  return edges.reduce((best, edge) => (edge.distance < best.distance ? edge : best)).point;
}

function wallFace(point: Vec2, wall: MaskRect, normal: Vec2) {
  if (Math.abs(normal.x) >= Math.abs(normal.y)) {
    const outward = v(normal.x < 0 ? -1 : 1, 0);
    return {
      point: v(
        outward.x < 0 ? wall.x : wall.x + wall.width,
        clamp(point.y, wall.y, wall.y + wall.height),
      ),
      normal: outward,
    };
  }
  const outward = v(0, normal.y < 0 ? -1 : 1);
  return {
    point: v(
      clamp(point.x, wall.x, wall.x + wall.width),
      outward.y < 0 ? wall.y : wall.y + wall.height,
    ),
    normal: outward,
  };
}

function reflect(spark: Spark, normal: Vec2, restitution: number) {
  const inward = dot(spark.velocity, normal);
  if (inward < 0) spark.velocity = minus(spark.velocity, times(normal, inward * (1 + restitution)));
}

function collideWall(spark: Spark, wall: MaskRect, previous: Vec2) {
  const p = spark.point;
  const inside = (point: Vec2) =>
    point.x >= wall.x &&
    point.x <= wall.x + wall.width &&
    point.y >= wall.y &&
    point.y <= wall.y + wall.height;
  // Resolve the entry face first, including when the new point is already
  // inside or has passed straight through a thin object this substep.
  const delta = minus(p, previous);
  let enter = 0,
    leave = 1,
    normal = v(),
    intersects = true;
  for (const axis of ['x', 'y'] as const) {
    const speed = delta[axis],
      low = wall[axis];
    const high = low + (axis === 'x' ? wall.width : wall.height);
    if (Math.abs(speed) < 1e-6) {
      if (previous[axis] < low || previous[axis] > high) {
        intersects = false;
        break;
      }
      continue;
    }
    const first = (low - previous[axis]) / speed;
    const second = (high - previous[axis]) / speed;
    const near = Math.min(first, second),
      far = Math.max(first, second);
    if (near > enter) {
      enter = near;
      normal = axis === 'x' ? v(speed > 0 ? -1 : 1, 0) : v(0, speed > 0 ? -1 : 1);
    }
    leave = Math.min(leave, far);
    if (enter > leave) {
      intersects = false;
      break;
    }
  }
  if (
    intersects &&
    !inside(previous) &&
    enter >= 0 &&
    enter <= 1 &&
    enter <= leave &&
    magnitude(normal)
  ) {
    spark.point = plus(plus(previous, times(delta, enter)), times(normal, 0.75));
    reflect(spark, normal, 0.38);
    return;
  }
  if (!inside(p)) return;
  const surface = wallContact(p, wall);
  const distances = [
    { value: Math.abs(previous.x - wall.x), normal: v(-1, 0) },
    { value: Math.abs(previous.x - wall.x - wall.width), normal: v(1, 0) },
    { value: Math.abs(previous.y - wall.y), normal: v(0, -1) },
    { value: Math.abs(previous.y - wall.y - wall.height), normal: v(0, 1) },
  ];
  const face = distances.reduce((best, next) => (next.value < best.value ? next : best));
  const contact = wallFace(surface, wall, face.normal);
  spark.point = plus(contact.point, times(contact.normal, 0.75));
  reflect(spark, contact.normal, 0.38);
  spark.previous = { ...spark.point };
}

/** Short-lived metal fragments with drag, surface reflection, and cooling streaks. */
export class Sparks {
  private particles: Spark[] = [];
  private walls: readonly MaskRect[] = [];
  private gpu: WebGLSparks | null = null;
  private gpuUnavailable = false;
  private elapsed = 0;
  private lastEmission = -Infinity;
  private enabled = true;
  private electricalPalette: ElectricalSparkPalette = defaultElectricalSparkPalette;
  private airflow: { point: Vec2; velocity: Vec2; radius: number } | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  captureState() {
    return cloneState({
      particles: this.particles,
      walls: this.walls,
      gpuUnavailable: this.gpuUnavailable,
      elapsed: this.elapsed,
      lastEmission: this.lastEmission,
      enabled: this.enabled,
      electricalPalette: this.electricalPalette,
      airflow: this.airflow,
    });
  }
  restoreState(state: ReturnType<Sparks['captureState']>) {
    this.gpu?.clear();
    const restored = cloneState(state);
    this.particles = restored.particles;
    this.walls = restored.walls;
    this.gpuUnavailable = restored.gpuUnavailable;
    this.elapsed = restored.elapsed;
    this.lastEmission = restored.lastEmission;
    this.enabled = restored.enabled;
    this.electricalPalette = restored.electricalPalette;
    this.airflow = restored.airflow;
  }

  get count() {
    return this.particles.length;
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.reset();
  }
  /** Compile the particle pipeline before gameplay can emit its first spark or ember. */
  prepare() {
    if (!this.enabled || this.gpu || this.gpuUnavailable) return Boolean(this.gpu);
    try {
      this.gpu = new WebGLSparks();
    } catch {
      this.gpuUnavailable = true;
    }
    return Boolean(this.gpu);
  }
  reset() {
    this.particles = [];
    this.lastEmission = -Infinity;
    this.walls = [];
    this.airflow = null;
    this.gpu?.clear();
  }

  /** Palette affects only electrical needles; metal sparks and embers retain their colors. */
  setElectricalPalette(palette: Partial<ElectricalSparkPalette>) {
    const channel = (value: number, fallback: number) =>
      Number.isFinite(value) ? clamp(value, 0, 1) : fallback;
    const color = palette.color ?? this.electricalPalette.color;
    const corona = palette.corona ?? this.electricalPalette.corona;
    this.electricalPalette = {
      color: [0, 1, 2].map((i) => channel(color[i], this.electricalPalette.color[i])) as [
        number,
        number,
        number,
      ],
      corona: [0, 1, 2].map((i) => channel(corona[i], this.electricalPalette.corona[i])) as [
        number,
        number,
        number,
      ],
    };
  }

  /** Brief electrical needles from an attachment point, in document pixels. */
  electric(point: Vec2, direction: Vec2, strength = 1): number {
    if (
      !this.enabled ||
      !Number.isFinite(strength) ||
      strength <= 0 ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      !Number.isFinite(direction.x) ||
      !Number.isFinite(direction.y)
    )
      return 0;
    const power = clamp(strength, 0.1, 3);
    const directional = magnitude(direction) > 0.001;
    const heading = directional ? Math.atan2(direction.y, direction.x) : 0;
    const count = Math.round(3 + power * 5);
    for (let index = 0; index < count; index++) {
      const angle = directional
        ? heading + (this.random() - 0.5) * 1.6
        : this.random() * Math.PI * 2;
      const ray = v(Math.cos(angle), Math.sin(angle));
      const origin = plus(point, times(ray, this.random() * 1.6));
      this.particles.push({
        point: origin,
        previous: { ...origin },
        velocity: times(ray, (220 + this.random() * 460) * Math.sqrt(power)),
        plane: null,
        age: 0,
        life: 0.06 + this.random() * 0.16,
        size: 0.65 + this.random() * 0.7,
        kind: 4,
        seed: this.random(),
      });
    }
    this.trim();
    return count;
  }

  /** Scene-space pickup motes; scale is scene units/metre (document pixels or world metres). */
  pickup(
    point: Vec2,
    interceptVelocity: Vec2,
    pathDirection: Vec2,
    color: readonly [number, number, number],
    scale: number,
    strength = 1,
    amount?: number,
  ): number {
    if (
      !this.enabled ||
      ![
        point.x,
        point.y,
        interceptVelocity.x,
        interceptVelocity.y,
        pathDirection.x,
        pathDirection.y,
        scale,
        strength,
      ].every(Number.isFinite) ||
      scale <= 0 ||
      strength <= 0 ||
      (amount !== undefined && !Number.isFinite(amount)) ||
      color.some((channel) => !Number.isFinite(channel) || channel < 0 || channel > 1)
    )
      return 0;
    const power = clamp(strength, 0.15, 1.5);
    const positionScale = scale / 28;
    const pixelScale = clamp(positionScale, 0.8, 3);
    const length = magnitude(pathDirection);
    const direction = length > 0.001 ? times(pathDirection, 1 / length) : v();
    const heading = Math.atan2(direction.y, direction.x);
    const interceptSpeed = magnitude(interceptVelocity);
    const phase = this.random() * Math.PI * 2;
    const tint: [number, number, number] = [...color];
    const count =
      amount === undefined ? Math.round(6 + power * 4) : clamp(Math.floor(amount), 0, 20);
    for (let index = 0; index < count; index++) {
      // Scatter birth positions slightly; travel stays aligned with the pickup entrance.
      const angle = phase + heading + ((index + (this.random() - 0.5) * 0.5) / count) * Math.PI * 2;
      const ray = v(Math.cos(angle), Math.sin(angle));
      const origin = plus(point, times(ray, Math.sqrt(this.random()) * 1.5 * positionScale));
      // A narrow wind trail follows the incoming pickup path at a fraction of contact speed.
      const driftAngle = heading + (this.random() - 0.5) * 0.2;
      const driftSpeed = interceptSpeed * (0.16 + this.random() * 0.08);
      this.particles.push({
        point: origin,
        previous: { ...origin },
        velocity: v(Math.cos(driftAngle) * driftSpeed, Math.sin(driftAngle) * driftSpeed),
        plane: null,
        age: 0,
        life: 0.4 + this.random() * 0.2,
        size: (0.7 + this.random() * 0.5) * pixelScale,
        kind: 5,
        seed: this.random(),
        color: tint,
      });
    }
    this.trim();
    return count;
  }

  /** Temporary gust from a passing vehicle or pointer, in document pixels/second. */
  disturb(point: Vec2, velocity: Vec2, radius = 90) {
    this.airflow = { point: { ...point }, velocity: { ...velocity }, radius };
  }
  dispose() {
    this.gpu?.dispose();
    this.gpu = null;
  }

  emit(impact: SparkImpact): number {
    if (!this.enabled || this.elapsed - this.lastEmission < 0.045) return 0;
    const intensity = sparkIntensity(impact);
    if (intensity <= 0) return 0;
    this.lastEmission = this.elapsed;
    const direction = sparkDeflection(impact);
    const tangent = minus(
      impact.velocity,
      times(impact.normal, dot(impact.velocity, impact.normal)),
    );
    const inward = Math.max(0, -dot(impact.velocity, impact.normal));
    const directness = inward / Math.max(0.001, inward + magnitude(tangent));
    const fan = plus(times(direction, 1 - directness), times(impact.normal, directness));
    const fanLength = magnitude(fan);
    const center = fanLength > 0.001 ? times(fan, 1 / fanLength) : impact.normal;
    const count = Math.round(24 + 80 * Math.sqrt(intensity));
    const speedMps = magnitude(impact.velocity) / Math.max(1, impact.pixelsPerMeter);
    const face = impact.wall ? wallFace(impact.point, impact.wall, impact.normal) : null;
    const surface = face?.point ?? impact.point;
    const normal = face?.normal ?? impact.normal;
    for (let index = 0; index < count; index++) {
      const jitter = (this.random() - 0.5) * (0.4 + intensity * 0.45 + directness * 1.5);
      const cos = Math.cos(jitter),
        sin = Math.sin(jitter);
      const spread = v(center.x * cos - center.y * sin, center.x * sin + center.y * cos);
      const speed = (140 + Math.min(420, speedMps * 30)) * (0.45 + this.random() * 1.15);
      const velocity = plus(times(spread, speed), times(tangent, 0.08));
      const clearance = impact.wall ? 1.35 + this.random() * 0.25 : 0.35 + this.random() * 0.3;
      const point = plus(surface, times(normal, clearance));
      this.particles.push({
        point,
        previous: { ...point },
        velocity,
        plane: { origin: surface, normal },
        age: 0,
        life: 0.18 + this.random() * 0.34,
        size: 0.85 + this.random() * 1.6,
        kind: 0,
        seed: this.random(),
      });
    }
    const flash = plus(surface, times(normal, impact.wall ? 1.5 : 0.8));
    this.particles.push({
      point: flash,
      previous: { ...flash },
      velocity: v(),
      plane: null,
      age: 0,
      life: 0.18,
      size: 5.5 + intensity * 4,
      kind: 3,
      seed: this.random(),
    });
    this.trim();
    return count + 1;
  }

  /** Dense, short-lived metal fragments and a flash where a bullet hits. */
  emitBulletImpact(point: Vec2, velocity: Vec2) {
    if (!this.enabled) return;
    const speed = magnitude(velocity);
    if (speed < 0.001) return;
    const normal = times(velocity, -1 / speed);
    const origin = plus(point, times(normal, 1.4));
    for (let index = 0; index < 40; index++) {
      const angle = (this.random() - 0.5) * 2.7;
      const direction = v(
        normal.x * Math.cos(angle) - normal.y * Math.sin(angle),
        normal.x * Math.sin(angle) + normal.y * Math.cos(angle),
      );
      const initial = plus(origin, times(direction, this.random() * 1.5));
      this.particles.push({
        point: initial,
        previous: { ...initial },
        velocity: times(
          direction,
          index < 12 ? 320 + this.random() * 300 : 150 + this.random() * 330,
        ),
        plane: { origin: point, normal },
        age: 0,
        life: 0.16 + this.random() * 0.24,
        size: 0.7 + this.random() * 1.2,
        kind: 0,
        seed: this.random(),
      });
    }
    this.particles.push({
      point: origin,
      previous: { ...origin },
      velocity: v(),
      plane: null,
      age: 0,
      life: 0.15,
      size: 8,
      kind: 3,
      seed: this.random(),
    });
    this.trim();
  }

  /** Rocket fragments share the collision and cooling behavior of impact sparks. */
  emitExplosion(point: Vec2, forward: Vec2, pixelsPerMeter: number, strength = 1): number {
    if (!this.enabled) return 0;
    const scale = Math.max(1, pixelsPerMeter);
    const power = clamp(strength, 0.5, 2);
    const heading = Math.atan2(forward.y, forward.x);
    const count = Math.round(32 + 20 * Math.sqrt(power));
    for (let index = 0; index < count; index++) {
      const angle = heading + index * Math.PI * (3 - Math.sqrt(5)) + (this.random() - 0.5) * 0.3;
      const ray = v(Math.cos(angle), Math.sin(angle));
      const speed = scale * (5 + this.random() * 9) * Math.sqrt(power);
      const origin = plus(point, times(ray, scale * 0.03));
      this.particles.push({
        point: origin,
        previous: { ...origin },
        velocity: times(ray, speed),
        plane: null,
        age: 0,
        life: 0.24 + this.random() * 0.36,
        size: 1 + this.random() * 1.1,
        kind: 1,
        seed: this.random(),
      });
    }
    this.trim();
    return count;
  }

  /** Embers start on the burning ink; their buoyant, wandering path runs in WebGL. */
  emitFire(mask: FireMask, dt: number) {
    if (!this.enabled || this.random() >= Math.min(1, dt * 15)) return;
    const center = v(mask.x + mask.width / 2, mask.y + mask.height / 2);
    const cosine = Math.cos(mask.angle ?? 0),
      sine = Math.sin(mask.angle ?? 0);
    for (let attempt = 0; attempt < 12; attempt++) {
      const radius = mask.fixedRadius ?? 0;
      const angle = this.random() * Math.PI * 2;
      const distance = Math.sqrt(this.random()) * radius;
      const candidate =
        radius > 0
          ? plus(mask.origin, v(Math.cos(angle) * distance, Math.sin(angle) * distance))
          : v(mask.x + this.random() * mask.width, mask.y + this.random() * mask.height);
      const dx = candidate.x - center.x,
        dy = candidate.y - center.y;
      const localX = dx * cosine + dy * sine;
      const localY = -dx * sine + dy * cosine;
      const col = Math.floor((localX / mask.width + 0.5) * mask.pixelWidth);
      const row = Math.floor((localY / mask.height + 0.5) * mask.pixelHeight);
      if (col < 0 || row < 0 || col >= mask.pixelWidth || row >= mask.pixelHeight) continue;
      if ((mask.alpha[row * mask.pixelWidth + col] ?? 0) < 32) continue;
      const point = v(
        center.x + localX * cosine - localY * sine,
        center.y + localX * sine + localY * cosine,
      );
      const progress =
        (mask.age -
          (radius > 0
            ? 0
            : (Math.hypot(point.x - mask.origin.x, point.y - mask.origin.y) / mask.farthest) *
              mask.spreadSeconds)) /
        mask.burnSeconds;
      if (progress <= 0 || progress >= 0.82) continue;
      this.addEmber(point);
      return;
    }
  }

  /** Sparse floating embers from tire fire, muzzle fire, and explosions. */
  emitFireAt(point: Vec2, radius: number, dt: number, rate = 10) {
    if (!this.enabled || this.random() >= Math.min(1, dt * rate)) return;
    const angle = this.random() * Math.PI * 2;
    const distance = Math.sqrt(this.random()) * radius;
    this.addEmber(plus(point, v(Math.cos(angle) * distance, Math.sin(angle) * distance)));
  }

  private addEmber(point: Vec2) {
    this.particles.push({
      point,
      previous: { ...point },
      velocity: v((this.random() - 0.5) * 76, -35 - this.random() * 100),
      plane: null,
      age: 0,
      life: 0.5 + this.random() * 1.25,
      size: 0.55 + Math.pow(this.random(), 2) * 1.25,
      kind: 2,
      seed: this.random(),
    });
    this.trim();
  }

  private trim() {
    if (this.particles.length > maxParticles)
      this.particles.splice(0, this.particles.length - maxParticles);
  }

  step(dt: number, scene: SparkScene = { walls: [] }) {
    this.elapsed += dt;
    if (this.airflow) {
      const decay = Math.exp(-dt * 5.5);
      this.airflow.velocity = times(this.airflow.velocity, decay);
      if (magnitude(this.airflow.velocity) < 1) this.airflow = null;
    }
    this.walls = scene.walls;
    if (!this.particles.length) return;
    const step = Math.min(dt, 0.05);
    for (const spark of this.particles) {
      spark.age += step;
      if (spark.kind === 2 || spark.kind === 3) continue;
      spark.previous = { ...spark.point };
      for (let substep = 0; substep < 2; substep++) {
        const previous = { ...spark.point };
        const electrical = spark.kind === 4;
        const pickup = spark.kind === 5;
        const drag = electrical ? 8 + spark.seed * 8 : pickup ? 0.7 : 3.2 + spark.seed * 6.3;
        spark.velocity = times(spark.velocity, Math.exp((-drag * step) / 2));
        if (electrical) {
          const turn = (spark.seed - 0.5) * 9 * step * 0.5;
          const cosine = Math.cos(turn),
            sine = Math.sin(turn);
          spark.velocity = v(
            spark.velocity.x * cosine - spark.velocity.y * sine,
            spark.velocity.x * sine + spark.velocity.y * cosine,
          );
        } else if (!pickup) spark.velocity.y += (38 + spark.seed * 84) * step * 0.5;
        spark.point = plus(spark.point, times(spark.velocity, step / 2));
        if (spark.plane) {
          const penetration = dot(minus(spark.point, spark.plane.origin), spark.plane.normal);
          if (penetration < 0) {
            spark.point = plus(spark.point, times(spark.plane.normal, -penetration + 0.4));
            reflect(spark, spark.plane.normal, 0.55);
          }
        }
        for (const wall of scene.walls) collideWall(spark, wall, previous);
        if (
          !pickup &&
          scene.car &&
          maskContainsPoint(scene.car.mask, scene.car.shape, spark.point)
        ) {
          const normal = maskSurfaceNormal(scene.car.mask, scene.car.shape, spark.point);
          for (
            let attempt = 0;
            attempt < 16 && maskContainsPoint(scene.car.mask, scene.car.shape, spark.point);
            attempt++
          )
            spark.point = plus(spark.point, times(normal, 1.2));
          reflect(spark, normal, 0.48);
        }
      }
    }
    this.particles = this.particles.filter((spark) => spark.age < spark.life);
  }

  draw(
    context: CanvasRenderingContext2D,
    toScreen: (point: Vec2) => Vec2,
    fade: number,
    visible: { width: number; height: number },
    pixelRatio = 1,
    host?: HTMLCanvasElement,
  ) {
    if (!this.enabled || !this.particles.length || fade <= 0) {
      this.gpu?.clear();
      return;
    }
    this.prepare();
    if (!this.gpu) return;
    const particles: SparkRenderParticle[] = this.particles.map((spark) => {
      const end = toScreen(spark.point);
      const direction = toScreen(plus(spark.point, spark.velocity));
      const motion = minus(direction, end);
      const streaked = spark.kind < 2 || spark.kind === 4;
      const start = streaked ? toScreen(spark.previous) : end;
      if (streaked) {
        const streak = minus(end, start);
        const length = magnitude(streak);
        const desired =
          spark.kind === 4
            ? Math.min(20, magnitude(motion) * 0.04)
            : Math.min(18, magnitude(motion) * (spark.kind === 1 ? 0.032 : 0.038));
        if (length > 0.001 && length < desired) {
          start.x = end.x - (streak.x / length) * desired;
          start.y = end.y - (streak.y / length) * desired;
        } else if (length < 1) {
          start.x -= motion.x * 0.02;
          start.y -= motion.y * 0.02;
        }
        if (spark.plane) {
          const origin = toScreen(spark.plane.origin);
          const normal = minus(toScreen(plus(spark.plane.origin, spark.plane.normal)), origin);
          const penetration = dot(minus(start, origin), normal) / Math.max(1e-6, magnitude(normal));
          if (penetration < 0.7) {
            const unit = times(normal, 1 / Math.max(1e-6, magnitude(normal)));
            start.x += unit.x * (0.7 - penetration);
            start.y += unit.y * (0.7 - penetration);
          }
        }
      }
      return {
        start,
        end,
        motion,
        age: spark.age,
        life: spark.life,
        size: spark.size,
        kind: spark.kind,
        seed: spark.seed,
        color: spark.color,
      };
    });
    const walls: MaskRect[] = [];
    if (host)
      for (const wall of this.walls) {
        const a = toScreen({ x: wall.x, y: wall.y });
        const b = toScreen({ x: wall.x + wall.width, y: wall.y + wall.height });
        const left = Math.min(a.x, b.x),
          top = Math.min(a.y, b.y);
        const width = Math.abs(a.x - b.x),
          height = Math.abs(a.y - b.y);
        if (left > visible.width || top > visible.height || left + width < 0 || top + height < 0)
          continue;
        walls.push({ x: left, y: top, width, height });
        if (walls.length === 32) break;
      }
    const airflow = this.airflow
      ? {
          point: toScreen(this.airflow.point),
          velocity: minus(
            toScreen(plus(this.airflow.point, this.airflow.velocity)),
            toScreen(this.airflow.point),
          ),
          radius: magnitude(
            minus(
              toScreen(plus(this.airflow.point, v(this.airflow.radius, 0))),
              toScreen(this.airflow.point),
            ),
          ),
        }
      : undefined;
    this.gpu.draw(
      context,
      particles,
      fade,
      visible,
      pixelRatio,
      host,
      walls,
      airflow,
      this.electricalPalette,
    );
  }
}
