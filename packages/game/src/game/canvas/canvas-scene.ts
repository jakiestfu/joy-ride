import { optionDefaults } from '../../options/catalog';
import {
  EmptySceneGeometry,
  worldPixelsPerMeter as ppm,
  worldToScene,
  type SceneHit,
  type SceneRect,
} from '../scene-geometry';
import { validateLevel, shapeVertices, type CanvasLevel, type LevelObject } from './canvas-level';
import { convexContact, sweepConvex } from '../../physics/collision/convex-contact';
import {
  Burnable,
  combustibleConfig,
  combustibleBurnDownDamage,
  combustibleEmission,
  combustibleExplosionEmission,
  combustibleAudioLevel,
} from '../../physics/combustion/combustible';
import {
  plus,
  minus,
  times,
  dot,
  magnitude,
  rotate,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import type { Renderer } from '../../rendering/renderer';
import type { VehicleDamage } from '../../physics/vehicle/vehicle-damage';
import { maskSupportPoint, maskSurfaceNormal } from '../../physics/vehicle/vehicle-mask';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { cloneState } from '../../state/clone-state';
import { BurnSpriteCache } from '../../physics/combustion/burn-sprite-cache';
import { flamethrowerDefaults, type FlamethrowerProfile } from '../../vehicle/presets';
import type { ShadowCaster } from '../../rendering/vehicle/vehicle-shadow';
import { rocketAreaImpact, type AreaImpact } from '../../physics/collision/area-impact';
import { applyVehicleWallImpact } from '../../physics/vehicle/vehicle-wall-impact';
import { fireExposure, type FireSource } from '../../physics/combustion/fire-transfer';
import { FireSourceIndex } from '../../physics/combustion/fire-source-index';

type SceneObject = {
  definition: LevelObject;
  vertices: Vec2[];
  bounds: SceneRect;
  burn: Burnable;
  alpha: Uint8Array;
  maskSize: number;
  graphicPath?: Path2D;
  graphicBitmap?: HTMLCanvasElement;
  destroyed: boolean;
  inkBurn: {
    exposure: number;
    touchedAt: number;
    age: number | null;
    origin: Vec2;
    burnSeconds: number;
    spreadSeconds: number;
    smokeRate: number;
  };
};
type ObjectHit = SceneHit & { objectId: string };
const cellSize = ppm * 24;
const boundsOf = (points: readonly Vec2[]): SceneRect => {
  const x = Math.min(...points.map((p) => p.x)),
    y = Math.min(...points.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) - x,
    height: Math.max(...points.map((p) => p.y)) - y,
  };
};
const expand = (r: SceneRect, pad: number): SceneRect => ({
  x: r.x - pad,
  y: r.y - pad,
  width: r.width + pad * 2,
  height: r.height + pad * 2,
});
const overlaps = (a: SceneRect, b: SceneRect) =>
  a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;

const maximumHealth = (definition: LevelObject) => {
  const behavior = definition.combustible || definition.breakable;
  return typeof behavior === 'object' ? (behavior.health ?? 100) : 100;
};
const burnSeconds = (definition: LevelObject, fallback: number) => {
  const behavior = definition.burnable || definition.combustible;
  return typeof behavior === 'object' ? (behavior.burnSeconds ?? fallback) : fallback;
};
const fireProfile = (definition: LevelObject) => ({
  ...flamethrowerDefaults,
  ...(typeof definition.burnable === 'object' ? definition.burnable : {}),
});

/** Data-backed objects; the same definitions can later be edited by a level designer.
 * No DOM scanning, element geometry, page transforms, or scroll offsets.
 */
export class CanvasScene extends EmptySceneGeometry {
  showHealthBars = optionDefaults.game.showHealthBars;
  /** Optional host-owned ground layer, drawn beneath the scene. */
  groundPainter?: NonNullable<import('../scene-geometry').SceneGeometry['drawGround']>;
  foregroundPainter?: NonNullable<import('../scene-geometry').SceneGeometry['drawForeground']>;
  private level: CanvasLevel;
  private objects = new Map<string, SceneObject>();
  private cells = new Map<string, Set<string>>();
  private largeObjects = new Set<string>();
  private renderer?: Renderer;
  private clock = 0;
  private burnSprites = new BurnSpriteCache();
  hasFireTargets() {
    for (const object of this.objects.values())
      if (
        !object.destroyed &&
        (object.definition.burnable || object.definition.combustible) &&
        (object.definition.combustible
          ? object.burn.stage !== 'burning'
          : object.inkBurn.age === null)
      )
        return true;
    return false;
  }
  constructor(level: CanvasLevel) {
    super();
    this.level = validateLevel(level);
    this.rebuild();
  }
  override get totalPoints() {
    return [...this.objects.values()].reduce(
      (sum, o) =>
        sum +
        (o.definition.breakable || o.definition.combustible || o.definition.burnable
          ? (o.definition.points ?? 25)
          : 0),
      0,
    );
  }
  override get managedBytes() {
    let bytes = this.objects.size * 1400 + this.cells.size * 64;
    for (const o of this.objects.values())
      bytes +=
        o.alpha.byteLength +
        (o.graphicBitmap ? o.graphicBitmap.width * o.graphicBitmap.height * 4 : 0) +
        this.burnSprites.bytesFor(o.graphicBitmap);
    return bytes;
  }
  getDefinition() {
    return validateLevel(this.level);
  }
  /** Live silhouettes only: destroyed objects and flat ink never occlude the parking lamps. */
  shadowCasters(rect: SceneRect): ShadowCaster[] {
    return this.query(rect)
      .filter((o) => !o.destroyed)
      .map((o) => ({
        vertices: o.vertices,
        stationary: true,
        heightM:
          o.definition.shadowHeightM ??
          (o.definition.graphic || o.definition.visible === false ? 0 : 1),
      }))
      .filter((o) => o.heightM > 0);
  }
  getObject(id: string) {
    const o = this.objects.get(id);
    return o
      ? {
          definition: cloneState(o.definition),
          health: o.burn.health,
          burnStage: o.definition.combustible
            ? o.burn.stage
            : o.definition.burnable
              ? o.destroyed
                ? 'burned'
                : o.inkBurn.age === null
                  ? 'intact'
                  : 'burning'
              : o.destroyed
                ? 'destroyed'
                : 'intact',
          destroyed: o.destroyed,
        }
      : undefined;
  }
  /** Atomic, validated replacement; invalid edits leave the running world untouched. */
  setDefinition(level: CanvasLevel) {
    const next = validateLevel(level);
    this.level = next;
    this.rebuild();
  }
  private editObjects(objects: readonly LevelObject[]) {
    const previous = new Map(this.objects),
      clock = this.clock;
    this.setDefinition({ ...this.level, objects });
    this.clock = clock;
    for (const [id, next] of this.objects) {
      const old = previous.get(id);
      if (old && JSON.stringify(old.definition) === JSON.stringify(next.definition))
        this.objects.set(id, old);
    }
  }
  upsertObject(object: LevelObject) {
    this.editObjects([...this.level.objects.filter((o) => o.id !== object.id), object]);
  }
  removeObject(id: string) {
    this.editObjects(this.level.objects.filter((o) => o.id !== id));
  }
  /** Replace a streamed group atomically, preserving all unrelated objects' live state. */
  setObjectGroup(prefix: string, objects: readonly LevelObject[]) {
    if (!prefix || objects.some((o) => !o.id.startsWith(prefix)))
      throw Error('Streamed objects must belong to their group prefix');
    this.editObjects([...this.level.objects.filter((o) => !o.id.startsWith(prefix)), ...objects]);
  }
  private keys(r: SceneRect) {
    const count =
      (Math.floor((r.x + r.width) / cellSize) - Math.floor(r.x / cellSize) + 1) *
      (Math.floor((r.y + r.height) / cellSize) - Math.floor(r.y / cellSize) + 1);
    if (count > 1024) return [];
    const keys: string[] = [];
    for (let y = Math.floor(r.y / cellSize); y <= Math.floor((r.y + r.height) / cellSize); y++)
      for (let x = Math.floor(r.x / cellSize); x <= Math.floor((r.x + r.width) / cellSize); x++)
        keys.push(`${x},${y}`);
    return keys;
  }
  private rebuild() {
    this.burnSprites.clear();
    this.clock = 0;
    this.objects.clear();
    this.cells.clear();
    this.largeObjects.clear();
    for (const definition of this.level.objects) {
      if (definition.enabled === false) continue;
      const vertices = shapeVertices(definition.shape).map((p) =>
        worldToScene(plus(rotate(p, definition.angle ?? 0), definition.position)),
      );
      const object: SceneObject = {
        definition,
        vertices,
        bounds: boundsOf(vertices),
        burn: new Burnable(maximumHealth(definition)),
        alpha: new Uint8Array(16 * 16).fill(255),
        maskSize: 16,
        destroyed: false,
        inkBurn: {
          exposure: 0,
          touchedAt: -Infinity,
          age: null,
          origin: worldToScene(definition.position),
          burnSeconds: burnSeconds(definition, flamethrowerDefaults.burnSeconds),
          spreadSeconds: fireProfile(definition).spreadSeconds,
          smokeRate: fireProfile(definition).smokePerSecond,
        },
      };
      if (definition.combustible || definition.burnable) {
        const area = vertices.reduce((sum, p, i) => {
            const q = vertices[(i + 1) % vertices.length];
            return sum + p.x * q.y - q.x * p.y;
          }, 0),
          sign = Math.sign(area);
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) {
            const p = {
              x: object.bounds.x + ((x + 0.5) / 16) * object.bounds.width,
              y: object.bounds.y + ((y + 0.5) / 16) * object.bounds.height,
            };
            const inside = vertices.every((a, i) => {
              const b = vertices[(i + 1) % vertices.length];
              return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) * sign >= 0;
            });
            object.alpha[y * 16 + x] = inside ? 255 : 0;
          }
      }
      this.objects.set(definition.id, object);
      const keys = this.keys(object.bounds);
      if (!keys.length) this.largeObjects.add(definition.id);
      for (const key of keys) {
        let cell = this.cells.get(key);
        if (!cell) {
          cell = new Set();
          this.cells.set(key, cell);
        }
        cell.add(definition.id);
      }
    }
  }
  private query(rect: SceneRect) {
    const keys = this.keys(rect);
    const ids = new Set(
      keys.length
        ? [...this.largeObjects, ...keys.flatMap((key) => [...(this.cells.get(key) ?? [])])]
        : this.objects.keys(),
    );
    return [...ids].map((id) => this.objects.get(id)!).filter((o) => overlaps(o.bounds, rect));
  }
  private visibleRect(pad = 0): SceneRect {
    const scroll = this.renderer?.sceneScroll() ?? v(),
      size = this.renderer?.viewportSize() ?? { width: 1280, height: 720 };
    return expand({ ...scroll, ...size }, pad);
  }
  override wallRects() {
    return this.query(this.visibleRect(160))
      .filter((o) => !o.destroyed && o.definition.solid !== false)
      .map((o) => o.bounds);
  }
  override beginStep(renderer: Renderer, seconds: number) {
    this.renderer = renderer;
    this.clock += seconds;
    for (const o of this.objects.values()) {
      this.prepareGraphic(o);
      if (o.destroyed) continue;
      if (o.definition.burnable && !o.definition.combustible) {
        const fire = o.inkBurn;
        if (this.clock - fire.touchedAt > 0.12) fire.exposure = 0;
        if (fire.age === null) continue;
        fire.age += seconds;
        if (fire.age >= fire.burnSeconds * 1.02 + fire.spreadSeconds) {
          this.destroyObject(o, 'burnout');
          continue;
        }
        if (overlaps(o.bounds, this.visibleRect(120)))
          this.renderer.emitSceneFire(
            {
              key: o,
              alpha: o.alpha,
              pixelWidth: o.maskSize,
              pixelHeight: o.maskSize,
              ...o.bounds,
              origin: fire.origin,
              age: fire.age,
              farthest: Math.max(1, Math.hypot(o.bounds.width, o.bounds.height)),
              spreadSeconds: fire.spreadSeconds,
              burnSeconds: fire.burnSeconds,
              smokeRate: fire.smokeRate,
            },
            seconds,
          );
        continue;
      }
      if (o.definition.combustible && o.burn.stage === 'burning')
        this.damage(
          o,
          combustibleBurnDownDamage(
            o.burn.maxHealth,
            seconds,
            burnSeconds(o.definition, combustibleConfig.burnDownSeconds),
          ),
        );
      const emission = o.definition.combustible
        ? combustibleEmission(o.burn.health, o.burn.maxHealth, o.bounds.width, o.bounds.height)
        : null;
      if (emission && overlaps(o.bounds, this.visibleRect(120))) this.fire(o, emission, seconds);
      if (o.destroyed && o.definition.combustible)
        this.fire(o, combustibleExplosionEmission(0), seconds);
    }
  }
  private fire(
    o: SceneObject,
    emission:
      | ReturnType<typeof combustibleExplosionEmission>
      | NonNullable<ReturnType<typeof combustibleEmission>>,
    dt: number,
  ) {
    this.renderer?.emitSceneFire(
      {
        key: o,
        alpha: o.alpha,
        pixelWidth: o.maskSize,
        pixelHeight: o.maskSize,
        ...o.bounds,
        origin: worldToScene(o.definition.position),
        farthest: Math.hypot(o.bounds.width, o.bounds.height),
        ...emission,
      },
      dt,
    );
  }
  /** Browser resources are lazy so level construction and geometry remain DOM independent. */
  private prepareGraphic(o: SceneObject) {
    const graphic = o.definition.graphic;
    if (
      !graphic ||
      o.graphicPath ||
      typeof Path2D === 'undefined' ||
      typeof document === 'undefined'
    )
      return;
    o.graphicPath = new Path2D(graphic.path);
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const center = worldToScene(o.definition.position);
    const shape = o.definition.shape;
    if (shape.type !== 'rectangle') return;
    const width = shape.width * ppm,
      height = shape.height * ppm;
    const [x, y, w, h] = graphic.viewBox;
    ctx.scale(size / o.bounds.width, size / o.bounds.height);
    ctx.translate(center.x - o.bounds.x, center.y - o.bounds.y);
    ctx.rotate(-(o.definition.angle ?? 0));
    ctx.translate(-width / 2, -height / 2);
    ctx.scale(width / w, height / h);
    ctx.translate(-x, -y);
    ctx.fill(o.graphicPath, 'evenodd');
    const rgba = ctx.getImageData(0, 0, size, size).data;
    o.alpha = Uint8Array.from({ length: size * size }, (_, i) => rgba[i * 4 + 3]);
    o.maskSize = size;
    const bitmap = document.createElement('canvas');
    const ratio = typeof window === 'undefined' ? 2 : Math.min(3, window.devicePixelRatio || 1);
    const density = Math.min(ratio, 1536 / Math.max(width, height));
    bitmap.width = Math.max(1, Math.ceil(width * density));
    bitmap.height = Math.max(1, Math.ceil(height * density));
    const paint = bitmap.getContext('2d')!;
    paint.scale(bitmap.width / w, bitmap.height / h);
    paint.translate(-x, -y);
    if (graphic.layers)
      for (const layer of graphic.layers) {
        paint.fillStyle = layer.color;
        paint.fill(new Path2D(layer.path), 'evenodd');
      }
    else {
      paint.fillStyle = o.definition.color ?? '#dc3027';
      paint.fill(o.graphicPath, 'evenodd');
    }
    o.graphicBitmap = bitmap;
  }
  private destroyObject(o: SceneObject, cause: 'break' | 'burnout' = 'break') {
    if (o.destroyed) return;
    o.destroyed = true;
    const point = worldToScene(o.definition.position),
      points = o.definition.points ?? 25;
    if (o.definition.combustible) {
      this.renderer?.emitCombustibleExplosion(
        point,
        typeof o.definition.combustible === 'object'
          ? (o.definition.combustible.blastRadiusPx ?? Math.max(78, o.bounds.width))
          : Math.max(78, o.bounds.width),
      );
      this.events?.emit({ kind: 'combustionExplosion', objectId: o.definition.id, point, points });
    } else
      this.events?.emit({
        kind: 'destructibleDestroyed',
        objectId: o.definition.id,
        point,
        points,
        cause,
      });
  }
  private damage(o: SceneObject, amount: number) {
    if (o.destroyed || (!o.definition.breakable && !o.definition.combustible)) return;
    if (!o.burn.damage(amount, this.clock * 1000)) return;
    this.destroyObject(o);
  }
  override stepVehicle(
    sim: Simulation,
    renderer: Renderer,
    _contain = false,
    damage?: VehicleDamage,
    _vehicleId?: string,
    intangible = false,
  ) {
    if (intangible || sim.mode !== 'car' || sim.car.explodedAt !== null) return;
    const mask = this.vehicleMask(sim.car.preset, damage);
    let center = renderer.documentPoint(sim.body.position);
    const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle)),
      side = v(-forward.y, forward.x);
    const halfLength = (mask.lengthM * ppm) / 2,
      halfWidth = (mask.widthM * ppm) / 2;
    for (let pass = 0; pass < 3; pass++) {
      const shape = { center, forward, side, halfLength, halfWidth };
      const vertices = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) =>
        plus(center, plus(times(forward, x * halfLength), times(side, y * halfWidth))),
      );
      let corrected = false;
      for (const o of this.query(expand(boundsOf(vertices), 2))) {
        if (o.destroyed || o.definition.solid === false) continue;
        const contact = convexContact(vertices, o.vertices);
        if (!contact) continue;
        const move = times(contact.normal, contact.depth + 0.01);
        sim.body.position.x += move.x / ppm;
        sim.body.position.y -= move.y / ppm;
        center = plus(center, move);
        corrected = true;
        const velocity = v(sim.body.velocity.x * ppm, -sim.body.velocity.y * ppm),
          approach = dot(velocity, contact.normal);
        if (approach >= 0) continue;
        const speed = -approach / ppm;
        const point = maskSupportPoint(mask.alpha, shape, times(contact.normal, -1));
        sim.body.velocity.x -= (approach * contact.normal.x) / ppm;
        sim.body.velocity.y += (approach * contact.normal.y) / ppm;
        sim.body.spin *= 0.8;
        if (pass === 0) {
          const impact = {
            point,
            normal: contact.normal,
            carNormal: maskSurfaceNormal(mask.alpha, shape, point),
            velocity,
            speedMps: speed,
            pixelsPerMeter: ppm,
            wall: o.bounds,
          };
          if (
            applyVehicleWallImpact(sim, damage, shape, impact, () =>
              this.damage(o, speed * combustibleConfig.impactDamagePerMps),
            )
          )
            this.events?.emit({ kind: 'impact', impact });
        }
        break;
      }
      if (!corrected) break;
    }
  }
  override projectileHit(from: Vec2, to: Vec2, radius: number): ObjectHit | null {
    let hit: ObjectHit | null = null,
      nearest = Infinity;
    for (const o of this.query(expand(boundsOf([from, to]), radius))) {
      if (o.destroyed || o.definition.solid === false) continue;
      const t = sweepConvex(from, to, radius, o.vertices);
      if (t !== null && t < nearest) {
        nearest = t;
        hit = { objectId: o.definition.id, point: plus(from, times(minus(to, from), t)) };
      }
    }
    return hit;
  }
  override bulletImpact(from: Vec2, to: Vec2, radius: number, knownHit?: SceneHit) {
    const hit = (knownHit as ObjectHit | undefined) ?? this.projectileHit(from, to, radius);
    if (!hit) return null;
    const o = this.objects.get(hit.objectId);
    if (o) this.damage(o, 12);
    return hit.point;
  }
  override rocketImpact(from: Vec2, to: Vec2, radius: number, strength = 1, knownHit?: SceneHit) {
    const hit = (knownHit as ObjectHit | undefined) ?? this.projectileHit(from, to, radius);
    if (!hit) return null;
    this.applyAreaImpact(hit.point, rocketAreaImpact(strength));
    return hit.point;
  }
  override arcTargets(center: Vec2, radius: number) {
    return this.query({
      x: center.x - radius,
      y: center.y - radius,
      width: radius * 2,
      height: radius * 2,
    })
      .filter((o) => !o.destroyed && (o.definition.breakable || o.definition.burnable))
      .map((o) => ({
        key: o,
        bounds: o.bounds,
        point: v(
          Math.max(o.bounds.x, Math.min(o.bounds.x + o.bounds.width, center.x)),
          Math.max(o.bounds.y, Math.min(o.bounds.y + o.bounds.height, center.y)),
        ),
      }))
      .filter((target) => magnitude(minus(target.point, center)) <= radius);
  }
  override applyAreaImpact(point: Vec2, profile: AreaImpact, affected = new Set<unknown>()) {
    const reach = profile.radiusPx;
    for (const o of this.query({
      x: point.x - reach,
      y: point.y - reach,
      width: reach * 2,
      height: reach * 2,
    })) {
      const distance = Math.max(
        0,
        magnitude(minus(worldToScene(o.definition.position), point)) -
          Math.hypot(o.bounds.width, o.bounds.height) / 2,
      );
      if (distance > reach || affected.has(o)) continue;
      affected.add(o);
      if (
        profile.ignite &&
        o.definition.burnable &&
        !o.definition.combustible &&
        o.inkBurn.age === null
      ) {
        o.inkBurn.age = 0;
        o.inkBurn.origin = { ...point };
      }
      this.damage(o, profile.damage * Math.max(0.2, 1 - distance / reach));
    }
  }
  override flameContact(
    from: Vec2,
    to: Vec2,
    radius: number,
    seconds: number,
    profile?: FlamethrowerProfile,
  ) {
    const hit = this.projectileHit(from, to, radius);
    if (!hit) return null;
    const o = this.objects.get(hit.objectId);
    if (o?.definition.burnable && !o.definition.combustible) {
      const options = typeof o.definition.burnable === 'object' ? o.definition.burnable : {};
      const fire = o.inkBurn;
      fire.touchedAt = this.clock;
      if (fire.age === null) {
        fire.exposure += Math.max(0, seconds);
        if (
          fire.exposure + 1e-6 >=
          (options.ignitionSeconds ??
            profile?.ignitionSeconds ??
            flamethrowerDefaults.ignitionSeconds)
        ) {
          fire.age = 0;
          fire.origin = { ...hit.point };
          fire.burnSeconds = burnSeconds(
            o.definition,
            profile?.burnSeconds ?? flamethrowerDefaults.burnSeconds,
          );
          fire.spreadSeconds =
            options.spreadSeconds ?? profile?.spreadSeconds ?? flamethrowerDefaults.spreadSeconds;
          fire.smokeRate = profile?.smokePerSecond ?? flamethrowerDefaults.smokePerSecond;
        }
      }
    } else if (o?.definition.combustible) {
      const ignition =
        typeof o.definition.burnable === 'object'
          ? o.definition.burnable.ignitionSeconds
          : undefined;
      const rate =
        ignition !== undefined
          ? (o.burn.maxHealth * (1 - combustibleConfig.ignitionFraction)) / Math.max(0.01, ignition)
          : combustibleConfig.damagePerSecond;
      this.damage(o, rate * Math.max(0, seconds));
    }
    return hit.point;
  }
  burningFireSources(): FireSource[] {
    const sources: FireSource[] = [];
    for (const o of this.objects.values()) {
      if (o.destroyed) continue;
      const fuel = !!o.definition.combustible;
      if (fuel ? o.burn.stage !== 'burning' : !o.definition.burnable || o.inkBurn.age === null)
        continue;
      const profile = fireProfile(o.definition);
      const { bounds } = o;
      const frontRadius = fuel
        ? Infinity
        : ((o.inkBurn.age ?? 0) / Math.max(0.01, o.inkBurn.spreadSeconds)) *
          Math.hypot(bounds.width, bounds.height);
      const origin = fuel ? worldToScene(o.definition.position) : o.inkBurn.origin;
      sources.push({
        point: origin,
        radiusPx: profile.spreadRadiusPx,
        spreadSeconds: profile.spreadSeconds,
      });
      sources.push({
        point: origin,
        bounds,
        radiusPx: profile.spreadRadiusPx,
        spreadSeconds: profile.spreadSeconds,
        mask: {
          alpha: o.alpha,
          pixelWidth: o.maskSize,
          pixelHeight: o.maskSize,
          origin,
          frontRadius,
        },
      });
    }
    return sources;
  }

  exposeToFire(sources: readonly FireSource[], dt: number) {
    if (!sources.length || dt <= 0) return;
    const index = new FireSourceIndex(sources);
    for (const o of this.objects.values()) {
      if (o.destroyed || (!o.definition.burnable && !o.definition.combustible)) continue;
      if (o.definition.combustible && o.burn.stage === 'burning') continue;
      if (!o.definition.combustible && o.inkBurn.age !== null) continue;
      const profile = fireProfile(o.definition);
      let heat = 0;
      let origin = o.inkBurn.origin;
      for (const source of index.near(o.bounds)) {
        const amount = fireExposure(dt, source, o.bounds, profile.spreadSeconds);
        if (amount > heat) {
          heat = amount;
          origin = source.point;
        }
      }
      if (!heat) continue;
      if (o.definition.combustible) {
        this.damage(o, heat * (1 - combustibleConfig.ignitionFraction) * o.burn.maxHealth);
      } else {
        const fire = o.inkBurn;
        fire.touchedAt = this.clock;
        fire.exposure += heat * profile.ignitionSeconds;
        if (fire.exposure + 1e-6 >= profile.ignitionSeconds) {
          fire.age = 0;
          fire.origin = { ...origin };
          fire.burnSeconds = profile.burnSeconds;
          fire.spreadSeconds = profile.spreadSeconds;
          fire.smokeRate = profile.smokePerSecond;
        }
      }
    }
  }

  override burningProximity(point: Vec2) {
    return Math.max(
      0,
      ...this.query({ x: point.x - 400, y: point.y - 400, width: 800, height: 800 })
        .filter(
          (o) =>
            !o.destroyed &&
            (o.definition.combustible || (o.definition.burnable && o.inkBurn.age !== null)),
        )
        .map(
          (o) =>
            (o.definition.combustible
              ? combustibleAudioLevel(o.burn.health, o.burn.maxHealth)
              : 0.55) *
            Math.max(0, 1 - magnitude(minus(worldToScene(o.definition.position), point)) / 400),
        ),
    );
  }
  drawForeground(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ) {
    this.foregroundPainter?.(ctx, scroll, viewport);
  }
  drawGround(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ) {
    if (this.groundPainter) {
      this.groundPainter(ctx, scroll, viewport);
      return;
    }
    ctx.fillStyle = '#171b1d';
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  }
  override draw(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ) {
    ctx.save();
    ctx.translate(-scroll.x, -scroll.y);
    for (const o of this.query({ ...scroll, ...viewport })) {
      const d = o.definition,
        center = worldToScene(d.position);
      if (o.destroyed || d.visible === false) continue;
      ctx.save();
      if (d.graphic && d.shape.type === 'rectangle') {
        this.prepareGraphic(o);
        if (o.graphicBitmap) {
          const [x, y, w, h] = d.graphic.viewBox;
          const width = d.shape.width * ppm,
            height = d.shape.height * ppm;
          let sprite = o.graphicBitmap;
          if (d.burnable && o.inkBurn.age !== null) {
            const origin = rotate(minus(o.inkBurn.origin, center), d.angle ?? 0);
            sprite = this.burnSprites.getRadialBurn(
              sprite,
              {
                originX: (origin.x / width + 0.5) * sprite.width,
                originY: (origin.y / height + 0.5) * sprite.height,
                farthest: Math.hypot(sprite.width, sprite.height),
                age: o.inkBurn.age,
                spreadSeconds: o.inkBurn.spreadSeconds,
                burnSeconds: o.inkBurn.burnSeconds,
              },
              0,
            );
          }
          ctx.translate(center.x, center.y);
          ctx.rotate(-(d.angle ?? 0));
          ctx.translate(-width / 2, -height / 2);
          ctx.drawImage(sprite, 0, 0, width, height);
          ctx.scale(width / w, height / h);
          ctx.translate(-x, -y);
          if (o.graphicPath && o.burn.healthFraction < 1) {
            ctx.fillStyle = `rgba(12,10,9,${(1 - o.burn.healthFraction) * 0.6})`;
            ctx.fill(o.graphicPath, 'evenodd');
          }
        }
        ctx.restore();
        continue;
      }
      if (d.burnable && o.inkBurn.age !== null)
        ctx.globalAlpha *= Math.max(
          0,
          1 - o.inkBurn.age / (o.inkBurn.burnSeconds + o.inkBurn.spreadSeconds),
        );
      ctx.shadowColor = '#0009';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      o.vertices.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle =
        d.color ??
        (d.appearance === 'barrel' ? '#a7332b' : d.appearance === 'crate' ? '#927051' : '#b5b2a5');
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = '#161a1d';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.translate(center.x, center.y);
      ctx.rotate(-(d.angle ?? 0));
      const width = d.shape.type === 'rectangle' ? d.shape.width * ppm : o.bounds.width,
        height = d.shape.type === 'rectangle' ? d.shape.height * ppm : o.bounds.height;
      if (d.appearance === 'crate') {
        ctx.strokeStyle = '#d5b48c88';
        ctx.lineWidth = 2;
        ctx.strokeRect(-width * 0.36, -height * 0.36, width * 0.72, height * 0.72);
        ctx.beginPath();
        ctx.moveTo(-width * 0.3, -height * 0.3);
        ctx.lineTo(width * 0.3, height * 0.3);
        ctx.moveTo(width * 0.3, -height * 0.3);
        ctx.lineTo(-width * 0.3, height * 0.3);
        ctx.stroke();
      }
      if (d.appearance === 'barrel') {
        ctx.strokeStyle = '#e2c4a2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(width, height) * 0.35, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#231d1b';
        ctx.fillRect(-3, -3, 6, 6);
      }
      if (d.appearance === 'barrier') {
        ctx.save();
        ctx.beginPath();
        const local = shapeVertices(d.shape);
        local.forEach((p, i) =>
          i ? ctx.lineTo(p.x * ppm, -p.y * ppm) : ctx.moveTo(p.x * ppm, -p.y * ppm),
        );
        ctx.closePath();
        ctx.clip();
        ctx.strokeStyle = '#c94232';
        ctx.lineWidth = 9;
        for (let x = -width - height; x < width + height; x += 22) {
          ctx.beginPath();
          ctx.moveTo(x - height / 2, -height / 2);
          ctx.lineTo(x + height / 2, height / 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (o.burn.healthFraction < 1) {
        ctx.fillStyle = `rgba(12,10,9,${(1 - o.burn.healthFraction) * 0.6})`;
        ctx.fillRect(-width * 0.3, -height * 0.3, width * 0.6, height * 0.6);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  drawHealthBars(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    _viewport: { width: number; height: number },
    _player?: VehicleEntity,
  ) {
    if (!this.showHealthBars) return;
    for (const o of this.query(this.visibleRect())) {
      const alpha = o.burn.healthBarAlpha(this.clock * 1000);
      if (alpha <= 0 || o.destroyed || (!o.definition.breakable && !o.definition.combustible))
        continue;
      const x = o.bounds.x + o.bounds.width / 2 - scroll.x,
        y = o.bounds.y - scroll.y - 14;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#141719';
      ctx.fillRect(x - 24, y, 48, 5);
      ctx.fillStyle = '#f2eee2';
      ctx.fillRect(x - 23, y + 1, 46 * o.burn.healthFraction, 3);
      ctx.font = '600 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.ceil(o.burn.health)} / ${o.burn.maxHealth}`, x, y - 4);
      ctx.restore();
    }
  }
  override captureState() {
    return {
      level: this.getDefinition(),
      clock: this.clock,
      objects: [...this.objects].map(([id, o]) => ({
        id,
        burn: cloneState({ ...o.burn }),
        destroyed: o.destroyed,
        inkBurn: cloneState(o.inkBurn),
      })),
    };
  }
  override restoreState(state: unknown) {
    const saved = state as ReturnType<CanvasScene['captureState']>;
    this.setDefinition(saved.level);
    this.clock = saved.clock;
    for (const snapshot of saved.objects) {
      const o = this.objects.get(snapshot.id);
      if (!o) continue;
      Object.assign(o.burn, snapshot.burn);
      o.destroyed = snapshot.destroyed;
      o.inkBurn = cloneState(snapshot.inkBurn);
    }
  }
  override destroy() {
    this.burnSprites.clear();
    this.objects.clear();
    this.cells.clear();
    this.largeObjects.clear();
  }
}
