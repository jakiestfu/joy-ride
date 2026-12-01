import { v, type Vec2 } from '../../vehicle/simulation';
import {
  liquidColor,
  liquidKind,
  type LiquidColor,
  type LiquidKind,
  type LiquidPourOptions,
  type LiquidSource,
} from '../../physics/liquid/liquid-config';
import { cloneState } from '../../state/clone-state';
import type { GroundField, GroundLiquids } from './ground-liquids';
import type { LiquidElementSeed } from './liquid-footprint';
import type { RenderCamera } from '../scene/render-camera';
import { recordDriveCount, recordDriveTiming } from '../performance';

type Puddle = { kind: LiquidKind; color?: LiquidColor; point: Vec2; amount: number };

/** Owns authored element fields and scene fixtures; the liquid solver owns their wet cells. */
export class LiquidAuthoring {
  private elementFields = new Map<object, { id: string; signature: string; center: Vec2 }>();
  private nextElementId = 1;
  private initialPuddles: Puddle[] = [];

  constructor(
    private readonly liquids: GroundLiquids,
    private readonly camera: RenderCamera,
    private readonly pixelSpace: boolean,
  ) {}

  captureState() {
    return cloneState({
      elementFields: this.elementFields,
      nextElementId: this.nextElementId,
      initialPuddles: this.initialPuddles,
    });
  }

  restoreState(state: ReturnType<LiquidAuthoring['captureState']>) {
    const restored = cloneState(state);
    this.elementFields = restored.elementFields;
    this.nextElementId = restored.nextElementId;
    this.initialPuddles = restored.initialPuddles;
  }

  /** Clear effect-owned fields while retaining scene fixtures for the next reset. */
  clearEffects() {
    this.elementFields.clear();
    this.nextElementId = 1;
  }

  /** Deposit into stable world coordinates; camera movement never moves the liquid. */
  pourWorldLiquid(
    kind: LiquidKind,
    point: Vec2,
    amount: number,
    color?: LiquidColor,
    stream?: string,
  ) {
    this.liquids.pour(
      kind,
      this.camera.particlePoint(point),
      this.camera.particleScale(),
      amount,
      v(),
      color,
      stream,
    );
  }

  /** Public scene API; initial deposits belong to the scene, not disposable effects. */
  addLiquid(source: LiquidSource, options: LiquidPourOptions) {
    const kind = liquidKind(source);
    const amount = options.amount ?? 24;
    if (
      !Number.isFinite(options.at.x) ||
      !Number.isFinite(options.at.y) ||
      !Number.isFinite(amount) ||
      amount <= 0
    )
      throw new RangeError('Liquid position and positive amount must be finite.');
    const color = options.color ? liquidColor(options.color) : undefined;
    if (options.initial) {
      const fixture = { kind, point: this.camera.documentPoint(options.at), amount, color };
      this.initialPuddles.push(fixture);
      this.depositInitialPuddle(fixture);
    } else this.pourWorldLiquid(kind, options.at, amount, color);
  }

  /** Reconcile authored page fields without creating a second contact or paint field. */
  syncElementLiquids(seeds: readonly LiquidElementSeed[]): Map<object, GroundField> {
    const started = performance.now();
    const present = new Set(seeds.map((seed) => seed.key));
    for (const [key, field] of this.elementFields)
      if (!present.has(key)) {
        this.liquids.removeSeed(field.id);
        this.elementFields.delete(key);
      }
    const active = new Map<object, GroundField>();
    let seededSvgThisFrame = false;
    for (const seed of seeds) {
      const start = this.localFromDocument({ x: seed.bounds.x, y: seed.bounds.y });
      const end = this.localFromDocument({
        x: seed.bounds.x + seed.bounds.width,
        y: seed.bounds.y + seed.bounds.height,
      });
      const center = v((start.x + end.x) / 2, (start.y + end.y) / 2);
      let field = this.elementFields.get(seed.key);
      const signatureChanged = field?.signature !== seed.signature;
      const positionChanged = field && (field.center.x !== center.x || field.center.y !== center.y);
      if (!field || signatureChanged || positionChanged) {
        if (seed.rasterize) {
          if (seededSvgThisFrame) {
            const previous = field && this.liquids.fieldForSeed(field.id);
            if (previous) active.set(seed.key, previous);
            continue;
          }
          seededSvgThisFrame = true;
        }
        recordDriveCount('liquid field reseeds');
        if (field && signatureChanged) recordDriveCount('liquid signature reseeds');
        if (field && positionChanged) recordDriveCount('liquid position reseeds');
        const seedStarted = performance.now();
        const id = field?.id ?? `element-liquid-${this.nextElementId++}`;
        const diameter = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
        const created = this.liquids.seedShape(
          id,
          seed.kind,
          seed.color,
          center,
          diameter,
          this.camera.particleScale(),
          (point) => seed.contains(this.pixelSpace ? point : this.camera.documentPoint(point)),
          seed.profile,
          this.pixelSpace ? seed.rasterize : undefined,
        );
        if (!created) continue;
        recordDriveTiming('liquid.seed', seedStarted);
        field = { id, signature: seed.signature, center };
        this.elementFields.set(seed.key, field);
      }
      const liquid = this.liquids.fieldForSeed(field.id);
      if (liquid) active.set(seed.key, liquid);
    }
    recordDriveTiming('liquid.authoring', started);
    return active;
  }

  /** Page-owned puddles are restored when the scene resets. */
  setInitialPuddles(puddles: readonly Puddle[]) {
    this.liquids.reset();
    this.elementFields.clear();
    this.nextElementId = 1;
    this.initialPuddles = puddles.map(({ kind, color, point, amount }) => ({
      kind,
      color: color ? ([...color] as LiquidColor) : undefined,
      point: { ...point },
      amount,
    }));
    this.restoreInitialPuddles();
  }

  restoreInitialPuddles() {
    for (const puddle of this.initialPuddles) this.depositInitialPuddle(puddle);
  }

  private depositInitialPuddle({ kind, color, point, amount }: Puddle) {
    const center = this.localFromDocument(point);
    const scale = this.camera.particleScale();
    const portions = Math.max(1, Math.ceil(amount / 2));
    for (let index = 0; index < portions; index++) {
      this.liquids.pour(kind, center, scale, amount / portions, v(), color);
      this.liquids.step(1 / 30);
    }
  }

  private localFromDocument(point: Vec2) {
    // Page and canvas-world liquid fields already use document pixels. A camera
    // round trip introduces subpixel drift during scrolling and re-rasterizes
    // every authored field even though its document position has not changed.
    return this.pixelSpace ? { ...point } : this.camera.worldFromDocument(point);
  }
}
