import { magnitude, minus, plus, rotate, times, v, type Vec2 } from '../../vehicle/simulation';
import {
  liquidFamily,
  liquidConceptMaterial,
  liquidConfig,
  type LiquidColor,
  type LiquidKind,
  type LiquidProperties,
} from '../../physics/liquid/liquid-config';
import type { FluidQuality } from './fluid-config';
import type { TirePaintSource } from '../marks/tire-paint';
import { LiquidShapeField, type LiquidShapeState } from './liquid-shape-field';
import { LiquidFire, igniteLiquidFire } from './liquid-fire';
import type { FireMask } from '../fire/fire-mask';
import { cloneState } from '../../state/clone-state';
import { recordDriveTiming } from '../performance';
import { conductLiquidFields } from './liquid-conduction';
import { connectedLiquidRegion } from './liquid-field-region';
import { burningLiquidSources } from './liquid-burning-sources';
import { sampleLiquidContact } from './liquid-contact-sampler';
import { rasterizeLiquidFootprint, type LiquidElementProfile } from './liquid-footprint';

const fieldSizeM = 4;
const fieldPixels: Record<FluidQuality, number> = { low: 128, medium: 160, high: 192 };
const authoredFieldPixels: Record<FluidQuality, number> = { low: 192, medium: 256, high: 384 };
const contactDensity = 0.115;
const fireStepInterval = 1 / 10;
const authoredFieldResolution = (extentPx: number, quality: FluidQuality) => {
  const displayRatio =
    typeof window === 'undefined' ? 1 : Math.min(3, Math.max(1, window.devicePixelRatio || 1));
  return Math.max(
    authoredFieldPixels[quality],
    Math.min(768, Math.ceil((extentPx * displayRatio) / 16) * 16),
  );
};
const sameColor = (a: LiquidColor, b: LiquidColor) =>
  a.every((channel, index) => channel === b[index]);

export type GroundField = {
  id: number;
  seedKey?: string;
  elementProfile?: LiquidElementProfile;
  kind: LiquidKind;
  color: LiquidColor;
  center: Vec2;
  pixelsPerMeter: number;
  resolution: number;
  extentM: number;
  fluid: LiquidShapeField;
  poured: number;
  fire?: LiquidFire;
  firePoured?: number;
  fireSampleAt?: number;
  fireUpdatedAt?: number;
  firePendingElapsed?: number;
};
export type LiquidTire = {
  point: Vec2;
  velocity: Vec2;
  radiusPx: number;
  slip?: number;
  paint?: Pick<TirePaintSource, 'color' | 'opacity'> | null;
};
export type LiquidContact = {
  /** Actual liquid recipes under the tire, including custom kinds. */
  materials: LiquidKind[];
  paint: TirePaintSource | null;
  /** Only live liquid fields provide pickup; splatters and tread marks never do. */
  paints: TirePaintSource[];
  splashFieldId: number | null;
};

/** A spinning tire throws paint behind the car; lateral slip throws it outward. */
export function tireSplatterDirection(
  spinning: boolean,
  bodyAngle: number,
  tireAngle: number,
  contactVelocity: Vec2,
  travel: Vec2,
): Vec2 {
  const rearward = rotate(v(-1), bodyAngle);
  const side = rotate(v(0, 1), bodyAngle + tireAngle);
  const lateral = contactVelocity.x * side.x + contactVelocity.y * side.y;
  if (spinning) {
    const speed = magnitude(contactVelocity);
    const travelWeight = Math.min(0.55, speed / 22);
    const sideWeight = Math.min(0.28, Math.abs(lateral) / 28);
    const direction = plus(
      plus(times(rearward, 1 - travelWeight - sideWeight), times(travel, travelWeight)),
      times(side, -Math.sign(lateral) * sideWeight),
    );
    return times(direction, 1 / Math.max(0.001, magnitude(direction)));
  }
  if (Math.abs(lateral) <= 0.8) return travel;
  const sideWeight = Math.min(1, Math.abs(lateral) / Math.max(0.8, magnitude(contactVelocity)));
  const direction = plus(
    times(travel, 1 - sideWeight),
    times(side, -Math.sign(lateral) * sideWeight),
  );
  return times(direction, 1 / Math.max(0.001, magnitude(direction)));
}

/** Page-fixed liquid shapes shared by authored elements and emitted streams. */
export class GroundLiquids {
  private fields: GroundField[] = [];
  private clock = 0;
  private fireTime = 0;
  private nextId = 1;
  private lastPours = new Map<
    string,
    {
      kind: LiquidKind;
      color: LiquidColor;
      point: Vec2;
      age: number;
      localAmount: number;
      radiusM: number;
    }
  >();
  private lastFirePlan = -Infinity;
  private seam: { previous: GroundField; current: GroundField; point: Vec2 } | null = null;
  wheelContacts: LiquidContact[] = [];
  private splashFields = new Map<number, number>();

  captureState() {
    const fields: { meta: Omit<GroundField, 'fluid'>; fluid: LiquidShapeState }[] = [];
    try {
      for (const { fluid, ...meta } of this.fields)
        fields.push({ meta: cloneState(meta), fluid: fluid.captureState() });
    } catch (error) {
      for (const field of fields) field.fluid.dispose();
      throw error;
    }
    return {
      fields,
      clock: this.clock,
      fireTime: this.fireTime,
      nextId: this.nextId,
      lastPours: cloneState(this.lastPours),
      lastFirePlan: this.lastFirePlan,
      seam: this.seam
        ? {
            previousId: this.seam.previous.id,
            currentId: this.seam.current.id,
            point: cloneState(this.seam.point),
          }
        : null,
      wheelContacts: cloneState(this.wheelContacts),
      splashFields: cloneState(this.splashFields),
      quality: this.quality,
      dispose: () => fields.forEach((field) => field.fluid.dispose()),
    };
  }

  restoreState(state: ReturnType<GroundLiquids['captureState']>) {
    this.reset();
    this.quality = state.quality;
    try {
      for (const { meta, fluid } of state.fields) {
        const copy = cloneState(meta);
        const instance = new LiquidShapeField(
          copy.kind,
          copy.resolution,
          copy.resolution,
          copy.color,
          copy.elementProfile,
        );
        instance.setCellSize((copy.extentM * copy.pixelsPerMeter) / copy.resolution);
        try {
          instance.restoreState(fluid);
        } catch (error) {
          instance.dispose();
          throw error;
        }
        this.fields.push({ ...copy, fluid: instance });
      }
    } catch (error) {
      this.reset();
      throw error;
    }
    this.clock = state.clock;
    this.fireTime = state.fireTime;
    this.nextId = state.nextId;
    this.lastPours = cloneState(state.lastPours);
    this.lastFirePlan = state.lastFirePlan;
    this.wheelContacts = cloneState(state.wheelContacts);
    this.splashFields = cloneState(state.splashFields ?? new Map());
    const previous = this.fields.find((field) => field.id === state.seam?.previousId);
    const current = this.fields.find((field) => field.id === state.seam?.currentId);
    this.seam =
      state.seam && previous && current
        ? { previous, current, point: cloneState(state.seam.point) }
        : null;
  }

  constructor(private quality: FluidQuality = 'high') {}

  get managedBytes() {
    return this.fields.reduce(
      (sum, field) => sum + 96 + (field.fire?.managedBytes ?? 0) + field.fluid.managedBytes,
      0,
    );
  }

  /** Active patch bounds for receiver-local fire sampling. */
  fireContactBounds() {
    return this.fields
      .filter((field) => liquidConfig[field.kind].burnable)
      .map((field) => {
        const size = field.extentM * field.pixelsPerMeter;
        return {
          x: field.center.x - size / 2,
          y: field.center.y - size / 2,
          width: size,
          height: size,
        };
      });
  }

  hasConductiveCandidate(points: readonly Vec2[], radius: number) {
    return this.fields.some((field) => {
      if (!liquidConfig[field.kind].conductive) return false;
      const half = (field.extentM * field.pixelsPerMeter) / 2 + radius;
      return points.some(
        (point) =>
          Math.abs(point.x - field.center.x) <= half && Math.abs(point.y - field.center.y) <= half,
      );
    });
  }

  reset() {
    for (const field of this.fields) field.fluid.dispose();
    this.fields = [];
    this.clock = 0;
    this.fireTime = 0;
    this.lastPours.clear();
    this.lastFirePlan = -Infinity;
    this.seam = null;
    this.wheelContacts = [];
    this.splashFields.clear();
  }

  /** New patches use the chosen resolution; existing pools keep their contents. */
  setQuality(quality: FluidQuality) {
    this.quality = quality;
  }

  removeSeed(key: string) {
    for (let index = this.fields.length - 1; index >= 0; index--) {
      const field = this.fields[index];
      if (field.seedKey !== key) continue;
      field.fluid.removeSeed();
      if (field.fluid.hasDeposits) field.seedKey = undefined;
      else {
        field.fluid.dispose();
        this.fields.splice(index, 1);
      }
      for (const [wheel, fieldId] of this.splashFields)
        if (fieldId === field.id) this.splashFields.delete(wheel);
    }
  }

  fieldForSeed(key: string) {
    return this.fields.find((field) => field.seedKey === key) ?? null;
  }

  /** Replace only the authored contribution; deposited liquid stays in this field. */
  seedShape(
    key: string,
    kind: LiquidKind,
    color: LiquidColor,
    center: Vec2,
    diameterPx: number,
    pixelsPerMeter: number,
    contains: (point: Vec2) => boolean,
    profile?: LiquidElementProfile,
    rasterize?: (
      resolution: number,
      center: Vec2,
      extentPx: number,
    ) => { mask: Uint8Array; coverage: number } | null,
  ) {
    let field = this.fieldForSeed(key);
    if (field && field.kind !== kind) {
      this.removeSeed(key);
      field = null;
    }
    const extentM = Math.max(fieldSizeM, diameterPx / pixelsPerMeter + 1.4);
    field ??= this.create(
      kind,
      color,
      center,
      pixelsPerMeter,
      profile,
      authoredFieldResolution(extentM * pixelsPerMeter, this.quality),
    );
    if (!field) return false;
    try {
      const fieldPpm = field.pixelsPerMeter;
      field.seedKey = key;
      field.elementProfile = profile;
      field.color = color;
      const requiredExtent = Math.max(
        fieldSizeM,
        diameterPx / fieldPpm + 1.4,
        2 * (magnitude(minus(center, field.center)) / fieldPpm + diameterPx / fieldPpm / 2 + 0.7),
      );
      if (field.poured === 0) field.extentM = requiredExtent;
      else if (requiredExtent > field.extentM) this.expand(field, requiredExtent / field.extentM);
      field.fluid.setCellSize((field.extentM * fieldPpm) / field.resolution);
      field.fluid.configure(color, profile);
      const displaced = field.fluid.displaced;
      const cellSize = (field.extentM * fieldPpm) / field.resolution;
      const maskStarted = performance.now();
      const direct = !displaced
        ? rasterize?.(field.resolution, field.center, field.extentM * fieldPpm)
        : null;
      const { mask, coverage } =
        direct ??
        rasterizeLiquidFootprint(
          field.resolution,
          field.center,
          field.extentM * fieldPpm,
          (point) => {
            if (!displaced) return contains(point);
            const offset = field.fluid.offsetAt(this.localPoint(field, point));
            return contains(v(point.x + offset.x * cellSize, point.y + offset.y * cellSize));
          },
          displaced
            ? undefined
            : {
                left: center.x - diameterPx / 2,
                top: center.y - diameterPx / 2,
                right: center.x + diameterPx / 2,
                bottom: center.y + diameterPx / 2,
              },
        );
      recordDriveTiming('liquid.mask', maskStarted);
      if (coverage <= 0) {
        this.removeSeed(key);
        return false;
      }
      const amount = Math.max(1, coverage * field.extentM * field.extentM * 3);
      field.poured = Math.max(field.poured, amount);
      const seedStarted = performance.now();
      field.fluid.seedMask(mask, 0.85, amount, color);
      recordDriveTiming('liquid.seedMask', seedStarted);
      return true;
    } catch (error) {
      this.removeSeed(key);
      throw error;
    }
  }

  pour(
    kind: LiquidKind,
    point: Vec2,
    pixelsPerMeter: number,
    amount: number,
    flowMps: Vec2,
    color: LiquidColor = liquidConfig[kind].color,
    stream = 'default',
  ) {
    if (amount <= 0) return;
    const last = this.lastPours.get(stream);
    const distance = last ? magnitude(minus(point, last.point)) / Math.max(1, pixelsPerMeter) : 0;
    const previous =
      last?.kind === kind && sameColor(color, last.color) && last.age < 0.12 && distance < 2.5
        ? last
        : undefined;
    const distanceM = previous ? distance : 0;
    const elapsed = Math.max(previous?.age ?? 1 / 120, 1 / 120);
    // A dose has one conserved amount. Slow motion keeps more liquid near a
    // point, so its footprint widens; fast motion draws a narrower sweep.
    const retained = Math.exp(-distanceM / 0.45);
    const localAmount = (previous?.localAmount ?? 0) * retained + amount;
    const targetRadiusM = Math.min(1.8, 0.11 + Math.sqrt(localAmount) * 0.32);
    const blend = -Math.expm1(-elapsed / 0.12);
    const radiusM = previous
      ? previous.radiusM + (targetRadiusM - previous.radiusM) * blend
      : targetRadiusM;
    this.deposit(
      kind,
      color,
      point,
      pixelsPerMeter,
      amount,
      flowMps,
      radiusM,
      previous?.point,
      previous?.radiusM,
    );
    this.lastPours.set(stream, {
      kind,
      color,
      point: { ...point },
      age: 0,
      localAmount,
      radiusM,
    });
  }

  /** A finite emission with an explicit footprint, independent of continuous pour history. */
  emit(
    kind: LiquidKind,
    point: Vec2,
    pixelsPerMeter: number,
    amount: number,
    radiusM: number,
    flowMps: Vec2,
    color: LiquidColor = liquidConfig[kind].color,
  ) {
    if (amount <= 0 || radiusM <= 0) return;
    this.deposit(kind, color, point, pixelsPerMeter, amount, flowMps, radiusM);
  }

  private deposit(
    kind: LiquidKind,
    color: LiquidColor,
    point: Vec2,
    pixelsPerMeter: number,
    amount: number,
    flowMps: Vec2,
    radiusM: number,
    from?: Vec2,
    fromRadiusM = radiusM,
  ) {
    const last = this.fields.at(-1);
    const mixing = kind === 'paint' || liquidConceptMaterial(kind)?.mixing;
    const compatible = (candidate: GroundField) => {
      if (
        !(
          candidate.kind === kind ||
          (liquidConceptMaterial(kind)?.mixing && liquidConceptMaterial(candidate.kind)?.mixing)
        ) &&
        !(mixing && candidate.kind === 'paint')
      )
        return false;
      if (!mixing && !sameColor(color, candidate.color)) return false;
      const reach = radiusM * pixelsPerMeter;
      const probes = [
        point,
        from ?? point,
        v((point.x + (from?.x ?? point.x)) / 2, (point.y + (from?.y ?? point.y)) / 2),
      ];
      return probes.some((probe) => {
        if (magnitude(minus(probe, candidate.center)) / pixelsPerMeter + radiusM > 6.8)
          return false;
        return [v(), v(reach), v(-reach), v(0, reach), v(0, -reach)].some((offset) => {
          const sample = plus(probe, offset);
          return (
            this.covers(candidate, sample) &&
            candidate.fluid.densityAt(this.localPoint(candidate, sample)) > 0.02
          );
        });
      });
    };
    const field =
      (last && compatible(last) ? last : [...this.fields].reverse().find(compatible)) ??
      this.create(kind, color, point, pixelsPerMeter);
    if (!field) return;
    if (field !== last && !last?.seedKey && last?.kind === kind && sameColor(color, last.color))
      this.seam = { previous: last, current: field, point: { ...point } };
    const overlapsSeam =
      this.seam?.current === field &&
      magnitude(minus(point, this.seam.point)) < pixelsPerMeter * 0.85;
    this.depositIn(
      field,
      point,
      overlapsSeam ? amount * 0.5 : amount,
      flowMps,
      radiusM,
      color,
      from,
      fromRadiusM,
    );
    if (overlapsSeam && this.seam)
      this.depositIn(
        this.seam.previous,
        point,
        amount * 0.5,
        flowMps,
        radiusM,
        color,
        from,
        fromRadiusM,
      );
  }

  private depositIn(
    field: GroundField,
    point: Vec2,
    amount: number,
    flowMps: Vec2,
    radiusM: number,
    pigmentColor: LiquidColor = field.color,
    from?: Vec2,
    fromRadiusM = radiusM,
  ) {
    field.poured += amount;
    const furthest = Math.max(
      magnitude(minus(point, field.center)),
      from ? magnitude(minus(from, field.center)) : 0,
    );
    const requiredExtent = 2 * (furthest / field.pixelsPerMeter + radiusM + 0.25);
    if (requiredExtent > field.extentM)
      this.expand(
        field,
        Math.min(14 / field.extentM, Math.max(1.25, requiredExtent / field.extentM)),
      );
    const local = this.localPoint(field, point);
    const flow = times(flowMps, field.resolution / field.extentM);
    field.fluid.pour(
      amount,
      this.clock + field.id,
      local,
      (radiusM * field.resolution) / field.extentM,
      flow,
      pigmentColor,
      this.localPoint(field, from ?? point),
      (fromRadiusM * field.resolution) / field.extentM,
    );
  }

  eject(kind: LiquidKind, point: Vec2, pixelsPerMeter: number, flowMps: Vec2, color?: LiquidColor) {
    this.pour(kind, point, pixelsPerMeter, 1.1, flowMps, color);
  }

  /** Visual droplets never become a second contact zone. */
  splatter(
    wheel: number,
    point: Vec2,
    direction: Vec2,
    radiusPx: number,
    amount: number,
    probe = false,
    energy = 1,
    coating?: Pick<TirePaintSource, 'color' | 'opacity'> | null,
  ) {
    if (amount <= 0) return false;
    const fieldId =
      this.wheelContacts[wheel]?.splashFieldId ?? (coating ? this.splashFields.get(wheel) : null);
    const field =
      fieldId == null
        ? probe || this.wheelContacts.length === 0
          ? [...this.fields]
              .reverse()
              .find(
                (candidate) =>
                  this.covers(candidate, point) && this.coverage(candidate, point) > 0.12,
              )
          : null
        : this.fields.find((candidate) => candidate.id === fieldId);
    if (!field || !this.covers(field, point)) return false;
    const local = this.localPoint(field, point);
    const scale = field.resolution / field.extentM / field.pixelsPerMeter;
    const channels = coating?.color
      .match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number);
    field.fluid.spray(
      local,
      direction,
      radiusPx * scale,
      amount * 1.5 * (coating?.opacity ?? 1),
      energy,
      channels?.length === 3 ? (channels as unknown as LiquidColor) : undefined,
    );
    return true;
  }

  private create(
    kind: LiquidKind,
    color: LiquidColor,
    center: Vec2,
    pixelsPerMeter: number,
    elementProfile?: LiquidElementProfile,
    seedResolution?: number,
  ): GroundField | null {
    const resolution = seedResolution ?? fieldPixels[this.quality];
    let fluid: LiquidShapeField;
    try {
      fluid = new LiquidShapeField(kind, resolution, resolution, color, elementProfile);
    } catch {
      return null;
    }
    const field: GroundField = {
      id: this.nextId++,
      kind,
      color,
      center,
      pixelsPerMeter,
      resolution,
      extentM: fieldSizeM,
      fluid,
      poured: 0,
      elementProfile,
    };
    fluid.setCellSize((field.extentM * pixelsPerMeter) / resolution);
    this.fields.push(field);
    return field;
  }

  step(dt: number, tires: readonly LiquidTire[] = []) {
    for (const [stream, pour] of this.lastPours) {
      pour.age += dt;
      if (pour.age > 1) this.lastPours.delete(stream);
    }
    this.clock += dt;
    if (this.clock < 1 / 30) return;
    const elapsed = Math.min(0.05, this.clock);
    this.clock = Math.max(0, this.clock - 1 / 30);
    this.fireTime += elapsed;
    const fuels = this.fields.filter((field) => liquidConfig[field.kind].burnable);
    if (
      this.fireTime - this.lastFirePlan >= 0.2 &&
      fuels.some((field) => field.fire?.starts.some(Number.isFinite)) &&
      fuels.some((field) => !field.fire || field.poured !== field.firePoured)
    ) {
      const grids = fuels.map((field) =>
        !field.fire || field.poured !== field.firePoured ? this.prepareFire(field) : field.fire,
      );
      igniteLiquidFire(grids, v(Infinity, Infinity), 0, this.fireTime);
      this.lastFirePlan = this.fireTime;
    }
    for (const field of this.fields) {
      const candidates: {
        from: Vec2;
        to: Vec2;
        radius: number;
        paint?: LiquidTire['paint'];
        slip: number;
      }[] = [];
      for (const tire of tires) {
        const speed = magnitude(tire.velocity);
        if (
          magnitude(minus(tire.point, field.center)) >
          field.extentM * field.pixelsPerMeter * 0.62
        )
          continue;
        const scale = field.resolution / field.extentM / field.pixelsPerMeter;
        const localTo = this.localPoint(field, tire.point);
        if (speed < 3 && (tire.slip ?? 0) < 0.05) continue;
        const from = v(
          tire.point.x - tire.velocity.x * elapsed,
          tire.point.y - tire.velocity.y * elapsed,
        );
        const localFrom = this.localPoint(field, from);
        candidates.push({
          from: localFrom,
          to: localTo,
          radius: Math.max(0.65, tire.radiusPx * scale),
          paint: tire.paint,
          slip: tire.slip ?? 0,
        });
      }
      const nearStarted = performance.now();
      const drags = candidates.filter((candidate) =>
        this.nearLiquid(field, candidate.from, candidate.to, candidate.radius),
      );
      recordDriveTiming('liquid.near', nearStarted);
      const fieldStarted = performance.now();
      for (const drag of drags) {
        const dragStarted = performance.now();
        field.fluid.drag(drag.from, drag.to, elapsed, drag.radius, 0);
        recordDriveTiming('liquid.drag', dragStarted);
        if (liquidFamily(field.kind) === 'paint' && drag.paint) {
          const channels = drag.paint.color
            .match(/[\d.]+/g)
            ?.slice(0, 3)
            .map(Number);
          if (channels?.length === 3) {
            const distance = magnitude(minus(drag.to, drag.from));
            const exchange =
              (1 - Math.exp(-distance / Math.max(1, drag.radius * 3) - drag.slip * elapsed * 2)) *
              drag.paint.opacity;
            const transferStarted = performance.now();
            field.fluid.transferPigment?.(
              drag.from,
              drag.to,
              drag.radius,
              channels as unknown as LiquidColor,
              exchange * 0.32,
            );
            recordDriveTiming('liquid.transfer', transferStarted);
          }
        }
      }
      const fire =
        liquidConfig[field.kind].burnable && field.fire?.starts.some(Number.isFinite)
          ? field.fire
          : undefined;
      const fireElapsed = fire
        ? this.fireTime - (field.fireUpdatedAt ?? this.fireTime - elapsed)
        : 0;
      const updateFire = !!fire && fireElapsed + 1e-9 >= fireStepInterval;
      const pendingBurn = field.firePendingElapsed ?? 0;
      const solveStarted = performance.now();
      field.fluid.step(
        elapsed,
        0,
        [],
        pendingBurn > 0 && fire?.rates.some((rate) => rate > 0) ? fire : undefined,
        pendingBurn || elapsed,
      );
      field.firePendingElapsed = 0;
      recordDriveTiming('liquid.solve', solveStarted);
      if (updateFire) {
        const fireStarted = performance.now();
        fire.update(this.fireTime, fireElapsed);
        field.fireUpdatedAt = this.fireTime;
        field.firePendingElapsed = fireElapsed;
        recordDriveTiming('liquid.fireMask', fireStarted);
      }
      // Pickup must pair pigment and depth from the same post-transport frame.
      recordDriveTiming('liquid.field', fieldStarted);
    }
    for (let index = this.fields.length - 1; index >= 0; index--) {
      const field = this.fields[index];
      if (
        !liquidConfig[field.kind].burnable ||
        !field.fire?.complete ||
        (field.firePendingElapsed ?? 0) > 0
      )
        continue;
      const remaining = field.fluid.captureFuel();
      if (remaining.some((value) => value >= 0.035)) {
        // Transport can leave a thin edge outside the original ignition snapshot.
        // Continue consuming that fuel instead of deleting visible liquid on a timer.
        this.prepareFire(field, remaining, 0.75);
        igniteLiquidFire(
          [field.fire],
          field.center,
          field.extentM * field.pixelsPerMeter,
          this.fireTime,
        );
      } else {
        if (field.seedKey) {
          field.fluid.reset();
          field.fire = undefined;
        } else {
          field.fluid.dispose();
          this.fields.splice(index, 1);
        }
      }
    }
    const sampleStarted = performance.now();
    this.wheelContacts = tires.map((tire, index) => {
      const contact = this.sampleContact(tire.point);
      if (contact.splashFieldId !== null) this.splashFields.set(index, contact.splashFieldId);
      else if (!tire.paint) this.splashFields.delete(index);
      return contact;
    });
    for (const index of this.splashFields.keys())
      if (index >= tires.length) this.splashFields.delete(index);
    recordDriveTiming('liquid.sample', sampleStarted);
  }

  private sampleContact(point: Vec2): LiquidContact {
    return sampleLiquidContact(
      this.fields,
      point,
      (field, at) => this.coverage(field, at),
      (field, at) => this.localPoint(field, at),
    );
  }

  private nearLiquid(field: GroundField, from: Vec2, to: Vec2, radius: number) {
    return field.fluid.mayIntersect(from, to, radius);
  }

  private expand(field: GroundField, factor: number) {
    if (factor <= 1) return;
    const previous = field.resolution;
    field.resolution = field.fluid.grow(factor);
    field.extentM *= field.resolution / previous;
    if (field.fire) {
      this.prepareFire(field);
      field.firePoured = -1;
    }
  }

  private localPoint(field: GroundField, point: Vec2) {
    return v(
      field.resolution / 2 +
        (((point.x - field.center.x) / field.pixelsPerMeter) * field.resolution) / field.extentM,
      field.resolution / 2 +
        (((point.y - field.center.y) / field.pixelsPerMeter) * field.resolution) / field.extentM,
    );
  }

  private covers(field: GroundField, point: Vec2) {
    const half = field.extentM * field.pixelsPerMeter * 0.5;
    return Math.abs(point.x - field.center.x) <= half && Math.abs(point.y - field.center.y) <= half;
  }

  private coverage(field: GroundField, point: Vec2) {
    if (!this.covers(field, point)) return 0;
    const density = field.fluid.densityAt(this.localPoint(field, point));
    return (
      Math.max(0, Math.min(1, (density - contactDensity + 0.012) / 0.024)) *
      (field.elementProfile?.opacity ?? liquidConfig[field.kind].alpha)
    );
  }

  contacts(kind: LiquidKind, points: readonly Vec2[]) {
    return this.fields
      .filter(
        (field) => field.kind === kind && points.some((point) => this.coverage(field, point) > 0.1),
      )
      .map((field) => field.id);
  }

  /** Snapshot connected conductive patches only on discharge, never during charging/rendering. */
  conductAt(sources: readonly Vec2[], radius = 0) {
    return conductLiquidFields(this.fields, sources, radius);
  }

  densityAt(kind: LiquidKind, point: Vec2) {
    return Math.max(
      0,
      ...this.fields
        .filter((field) => field.kind === kind && this.covers(field, point))
        .map((field) => field.fluid.densityAt(this.localPoint(field, point))),
    );
  }

  private prepareFire(field: GroundField, density = field.fluid.captureFuel(), lifetime?: number) {
    const properties: LiquidProperties = liquidConfig[field.kind];
    const extent = field.extentM * field.pixelsPerMeter;
    const fire = new LiquidFire(
      density,
      field.resolution,
      {
        x: field.center.x - extent / 2,
        y: field.center.y - extent / 2,
        width: extent,
        height: extent,
      },
      lifetime ?? properties.burnLifetime ?? properties.burnSeconds ?? 12,
      properties.fireSpreadMps ?? liquidConfig.oil.fireSpreadMps,
      field.pixelsPerMeter,
    );
    if (field.fire) fire.inherit(field.fire, this.fireTime);
    field.fire = fire;
    field.firePoured = field.poured;
    field.fireSampleAt = this.fireTime;
    // Spread costly fuel-mask updates across the three 30 Hz liquid ticks.
    field.fireUpdatedAt = this.fireTime - ((field.id % 3) * fireStepInterval) / 3;
    field.firePendingElapsed = 0;
    return fire;
  }

  /** Fire follows the actual wet footprint, including disconnected islands within one patch. */
  igniteConducted(points: readonly Vec2[], radius: number) {
    if (!points.length) return;
    // One graph plan for the whole pulse, including disconnected flammable pools beside water.
    // Snapshot only nearby fuel; no point-by-point GPU sampling or per-frame readbacks.
    const grids = connectedLiquidRegion(
      this.fields.filter((field) => liquidConfig[field.kind].burnable),
      points,
      radius,
    ).map((field) =>
      !field.fire || field.firePoured !== field.poured ? this.prepareFire(field) : field.fire!,
    );
    if (!grids.length) return;
    igniteLiquidFire(grids, points[0], radius, this.fireTime, points.slice(1));
    for (const grid of grids) grid.update(this.fireTime, 0);
    this.lastFirePlan = this.fireTime;
  }

  igniteAt(point: Vec2, radius = 0) {
    if (this.fireTime - this.lastFirePlan < 0.15) return;
    const samples = [point];
    if (radius > 0)
      for (let i = 0; i < 8; i++)
        samples.push(
          v(
            point.x + Math.cos((i * Math.PI) / 4) * radius,
            point.y + Math.sin((i * Math.PI) / 4) * radius,
          ),
        );
    const touched = this.fields.filter(
      (field) =>
        liquidConfig[field.kind].burnable &&
        samples.some((sample) => this.coverage(field, sample) > 0.08),
    );
    if (!touched.length) return;
    this.lastFirePlan = this.fireTime;
    if (
      touched.every(
        (field) =>
          field.fire &&
          field.firePoured === field.poured &&
          samples.every((sample) => {
            const index = field.fire!.indexAt(sample);
            return (
              index < 0 ||
              field.fire!.fuel[index] < 0.035 ||
              Number.isFinite(field.fire!.starts[index])
            );
          }),
      )
    )
      return;
    const grids = this.fields
      .filter((field) => liquidConfig[field.kind].burnable)
      .map((field) => {
        if (
          !field.fire ||
          (field.poured !== field.firePoured && this.fireTime - (field.fireSampleAt ?? 0) >= 0.2)
        )
          return this.prepareFire(field);
        return field.fire;
      });
    igniteLiquidFire(grids, point, radius, this.fireTime);
    for (const grid of grids) grid.update(this.fireTime, 0);
  }

  igniteAlong(from: Vec2, to: Vec2, radius = 0) {
    for (let index = 0; index <= 4; index++)
      this.igniteAt(
        v(from.x + ((to.x - from.x) * index) / 4, from.y + ((to.y - from.y) * index) / 4),
        radius,
      );
  }

  /** Active fuel cells, sampled across each field for fire transfer to page objects. */
  burningSources(heatReach: number): Vec2[] {
    return burningLiquidSources(this.fields, this.fireTime, heatReach);
  }

  burningMasks(): FireMask[] {
    return this.fields.flatMap((field) => {
      const fire = field.fire;
      if (!liquidConfig[field.kind].burnable || !fire?.lit) return [];
      return [
        {
          key: field,
          alpha: fire.alpha,
          pixelWidth: fire.resolution,
          pixelHeight: fire.resolution,
          ...fire.rect,
          origin: field.center,
          age: 0.4,
          farthest: Math.max(1, fire.rect.width),
          spreadSeconds: 0,
          burnSeconds: 1,
          intensity: 0.55,
          smokeRate: 10,
          revision: fire.revision,
        },
      ];
    });
  }

  kindAt(point: Vec2): LiquidKind | null {
    let oil = false;
    let paint = false;
    let mud = false;
    for (let index = this.fields.length - 1; index >= 0; index--) {
      const field = this.fields[index];
      if (this.coverage(field, point) <= 0.1) continue;
      if (liquidFamily(field.kind) === 'water') return 'water';
      if (liquidFamily(field.kind) === 'oil') oil = true;
      if (liquidFamily(field.kind) === 'paint') paint = true;
      if (liquidFamily(field.kind) === 'mud') mud = true;
    }
    return mud ? 'mud' : oil ? 'oil' : paint ? 'paint' : null;
  }

  /** Reclaim GPU pools beyond a canvas world's active neighbourhood. */
  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    this.fields = this.fields.filter((field) => {
      const radius = field.extentM * field.pixelsPerMeter * 1.5;
      const keep =
        field.center.x + radius >= bounds.x &&
        field.center.x - radius <= bounds.x + bounds.width &&
        field.center.y + radius >= bounds.y &&
        field.center.y - radius <= bounds.y + bounds.height;
      if (!keep) field.fluid.dispose();
      return keep;
    });
    if (
      this.seam &&
      (!this.fields.includes(this.seam.previous) || !this.fields.includes(this.seam.current))
    )
      this.seam = null;
  }

  draw(
    context: CanvasRenderingContext2D,
    project: (point: Vec2) => Vec2,
    scale: number,
    opacity: number,
    viewport?: { width: number; height: number },
  ) {
    const started = performance.now();
    context.save();
    context.globalAlpha = opacity;
    for (const field of this.fields) {
      const center = project(field.center);
      const size = field.extentM * field.pixelsPerMeter * scale;
      const visibleRadius = field.fluid.hasSplatter ? size * 1.5 : size / 2;
      if (
        viewport &&
        (center.x + visibleRadius < 0 ||
          center.y + visibleRadius < 0 ||
          center.x - visibleRadius > viewport.width ||
          center.y - visibleRadius > viewport.height)
      )
        continue;
      context.save();
      context.translate(center.x - size / 2, center.y - size / 2);
      context.scale(size / field.resolution, size / field.resolution);
      field.fluid.draw(context);
      context.restore();
    }
    context.restore();
    recordDriveTiming('liquid.draw', started);
  }
}
