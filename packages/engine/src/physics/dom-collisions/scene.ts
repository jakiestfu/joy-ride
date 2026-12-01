import { advanceCrushPaintBurst, type CrushPaintBurst } from '../paint/crush-paint';
import { StopZoneGeometryFrame } from '../zones/stop-zones';
import {
  identityDocumentProjection,
  type DocumentProjection,
} from '../../rendering/scene/page-scene';
import type { Rect, Glyph, TextFragment, TextRun } from '../artwork/artwork-types';
import { glyphFragments, carveInk, blastInk } from '../artwork/artwork-fragments';
import {
  discoverTextArtwork,
  discoverGraphicArtwork,
  restoreArtwork,
} from '../artwork/artwork-discovery';
import { ArtworkLayout } from '../artwork/artwork-layout';
import { AutoPaint } from '../paint/auto-paint';
import {
  magnitude,
  minus,
  plus,
  times,
  v,
  type Vec2,
  type Simulation,
} from '../../vehicle/simulation';
import type { Renderer } from '../../rendering/renderer';
import { VehicleMasks } from '../vehicle/vehicle-mask';
import { VehicleDamage } from '../vehicle/vehicle-damage';
import type { VehiclePreset } from '../../vehicle/presets';
import {
  advanceLetterAgainstWalls,
  hitLetter,
  letterCollisionRect,
  type LetterMotion,
} from '../artwork/letter-motion';
import { effectResetAlpha } from '../../rendering/effect-reset';
import { attractPiece, type AttractorField } from '../zones/attractor';
import { rocketAreaImpact, type AreaImpact } from '../collision/area-impact';
import type { TirePaintSource } from '../../rendering/marks/tire-paint';
import { flamethrowerDefaults, type FlamethrowerProfile } from '../../vehicle/presets';
import {
  combustibleConfig,
  combustibleBurnDownDamage,
  combustibleAudioLevel,
  combustibleDamage,
  objectPoints,
} from '../combustion/combustible';
import { advanceDomCombustibleFire } from './combustion/combustible-fire';
import { combustibleMask } from '../combustion/combustible-mask';
import type { PlaygroundRegistry } from '../../authoring/bindings/registry';
import type { ObjectSpec, LiquidElementOptions } from '../../authoring/config/schema';
import { cloneState } from '../../state/clone-state';
import { BurnSpriteCache } from '../combustion/burn-sprite-cache';
import { AttachedTextLayers } from '../artwork/attached-text-layers';
import { FragmentAtlas } from '../artwork/fragment-atlas';
import { burnOpacity } from '../combustion/burn-opacity';
import { elementTirePaint } from './presentation/paint';
import { DomLiquidBacking } from './liquid/liquid-backing';
import { stepElementLiquids, tirePaintAt } from './liquid/liquid-step';
import { elementLiquidSource, type ElementLiquidSource } from './liquid/liquid';
import { suppressPaintTransitions } from '../paint/paint-transition';
import { measureElementBox as measurePaintBox, type ElementBox } from './contact/element-shape';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import {
  drawDomArtwork,
  drawDomCollisionDebug,
  drawDomHealthBars,
  drawDomTargetMask,
} from './presentation/collision-presentation';
import { DomArtworkFire, domFireInterval } from './artwork/artwork-fire';
import { DomBurnSurfaces } from './combustion/burn-surfaces';
import { measureElementBox } from './contact/element-shape';
import {
  burningFuelSources,
  fireBehavior,
  fireExposure,
  type FireSource,
} from '../combustion/fire-transfer';
import { FireSourceIndex } from '../combustion/fire-source-index';
import { crushVehicleTargets, type CrushedState } from './contact/crush-contact';
import { applyDomAreaImpact } from './contact/area-impact';
import { firstDomProjectileHit, type ProjectileHit } from './contact/projectile-hit';
import { recordDriveCount, recordDriveTiming } from '../../rendering/performance';
import { DomObjectSelection, type SelectionKind } from './object-selection';
import { CombustibleObject } from './combustion/combustible-object';
import { resolveVehicleWallContacts } from './contact/vehicle-wall-contact';
export { CombustibleObject } from './combustion/combustible-object';
export type { ProjectileHit } from './contact/projectile-hit';
import { strikeVehicleArtwork, type VehicleShape } from './artwork/vehicle-artwork-contact';
export { carRectangleOverlap } from './artwork/vehicle-artwork-contact';

type Wall = { element: Element; rect: Rect; viewportAnchored?: boolean };
type LiquidElement = Wall & {
  source: TirePaintSource | null;
  liquidSource: ElementLiquidSource | null;
  geometry: ElementBox | null;
};
type Crushable = Wall & { points: number };
type Combustible = CombustibleObject;
export type { CollisionImpact } from '../../game/scene-geometry';
import type { CollisionImpact, SceneGeometry } from '../../game/scene-geometry';
import type { GameEvents } from '../../game/game-events';

type DomCollisionsOptions = {
  onImpact?: (impact: CollisionImpact) => void;
  sceneOffset?: () => Vec2;
  damage?: VehicleDamage;
  onCrush?: (element: HTMLElement, points: number, point: Vec2) => void;
  onScrape?: (impact: CollisionImpact) => void;
  onCombustibleExplosion?: (point: Vec2, points: number, element?: Element) => void;
  onDestructibleDestroyed?: (
    point: Vec2,
    points: number,
    element?: Element,
    cause?: 'break' | 'burnout',
  ) => void;
  projection?: DocumentProjection;
};
const viewportAnchoredWall = (element: Element) => {
  for (
    let node: Element | null = element;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const position = getComputedStyle(node).position;
    if (position === 'fixed' || position === 'sticky') return true;
  }
  return false;
};

/** Optional DOM collisions. Text keeps its layout but its visible glyphs live on the canvas. */
export class DomCollisions implements SceneGeometry {
  private onImpact?: DomCollisionsOptions['onImpact'];
  private readonly sceneOffset: () => Vec2;
  private readonly projection: DocumentProjection;
  private readonly damage: VehicleDamage;
  private onCrush?: DomCollisionsOptions['onCrush'];
  private onScrape?: DomCollisionsOptions['onScrape'];
  private onCombustibleExplosion?: DomCollisionsOptions['onCombustibleExplosion'];
  private onDestructibleDestroyed?: DomCollisionsOptions['onDestructibleDestroyed'];
  private autoPaint: AutoPaint | null = null;
  private runs: TextRun[] = [];
  private walls: Wall[] = [];
  private crushables: Crushable[] = [];
  private combustibles = new Map<Element, Combustible>();
  private pointSources = new Map<Element, number>();
  private awardedObjects = new Set<Element>();
  private solidObjects: Wall[] = [];
  private showHealthBars = true;
  private hoveredVehicleId: string | null = null;
  private destructibleBurnSeconds: number | undefined;
  private flameDamageThisStep = new Map<Combustible, number>();
  private stepSeconds = 1 / 60;
  private crushed = new Map<HTMLElement, CrushedState>();
  private crushSpills = new Map<HTMLElement, CrushPaintBurst>();
  private liquidElements: LiquidElement[] = [];
  private paintTransitions = new Map<HTMLElement, () => void>();
  private liquidBackings = new Map<Element, DomLiquidBacking>();
  private lastAutoPaintGeometryRevision = -1;
  private dirty = true;
  private lastScan = -Infinity;
  private lastMeasure = -Infinity;
  // Registry changes rescan the page. Each run's layout signature then decides whether
  // its glyphs need measuring; forcing every run to remeasure on any DOM mutation (such as
  // a burning image's own wrapper) made each scan a full-page glyph layout pass.
  private readonly selection = new DomObjectSelection(() => {
    this.dirty = true;
    this.lastScan = -Infinity;
  });
  private readonly artwork: ArtworkLayout;
  private masks = new VehicleMasks();
  private preset: VehiclePreset | null = null;
  private lettersFadeStartedAt: number | null = null;
  readonly artworkFire = new DomArtworkFire();
  private externalFireElapsed = 0;
  private burnSprites = new BurnSpriteCache();
  private textLayers = new AttachedTextLayers();
  private fragmentAtlas = new FragmentAtlas(this.burnSprites);
  private readonly burnSurfaces = new DomBurnSurfaces();

  /** DOM references stay live; mutable collision data and engine-owned styles are copied. */
  captureState() {
    const styles = new Map<
      HTMLElement,
      {
        opacity: string;
        scale: string;
        transform: string;
        transition: string;
        transformOrigin: string;
        crushed: boolean;
        crushedClasses: string[];
      }
    >();
    for (const element of [...this.crushed.keys(), ...this.combustibles.keys()]) {
      if (!(element instanceof HTMLElement)) continue;
      styles.set(element, {
        opacity: element.style.opacity,
        scale: element.style.scale,
        transform: element.style.transform,
        transition: element.style.transition,
        transformOrigin: element.style.transformOrigin,
        crushed: 'jrCrushed' in element.dataset,
        crushedClasses: (this.crushed.get(element)?.classes ?? []).filter((token) =>
          element.classList.contains(token),
        ),
      });
    }
    return {
      data: cloneState({
        runs: this.runs,
        walls: this.walls,
        crushables: this.crushables,
        combustibles: this.combustibles,
        pointSources: this.pointSources,
        awardedObjects: this.awardedObjects,
        showHealthBars: this.showHealthBars,
        destructibleBurnSeconds: this.destructibleBurnSeconds,
        flameDamageThisStep: this.flameDamageThisStep,
        stepSeconds: this.stepSeconds,
        crushed: this.crushed,
        crushSpills: this.crushSpills,
        liquidElements: this.liquidElements,
        dirty: this.dirty,
        lastScan: this.lastScan,
        lastMeasure: this.lastMeasure,
        preset: this.preset,
        lettersFadeStartedAt: this.lettersFadeStartedAt,
        artworkFire: this.artworkFire.state(),
        externalFireElapsed: this.externalFireElapsed,
        sourceVehicleId: this.sourceVehicleId,
        ignitedRoots: this.ignitedRoots,
      }),
      automaticPaint: !!this.autoPaint,
      burnSurfaces: this.burnSurfaces.captureState(),
      styles,
      at: performance.now(),
    };
  }

  restoreState(state: ReturnType<DomCollisions['captureState']>) {
    const previous = this.captureState();
    try {
      this.applyState(state);
    } catch (error) {
      try {
        this.applyState(previous);
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'DOM collision checkpoint rollback failed',
          { cause: rollbackError },
        );
      }
      throw error;
    }
  }

  private applyState(state: ReturnType<DomCollisions['captureState']>) {
    const data = cloneState(state.data);
    this.clearPaintSurfaces();
    this.burnSurfaces.reset();
    this.restoreCrushables();
    this.restoreCombustibles();
    this.restoreText();
    this.runs = data.runs;
    this.walls = data.walls;
    this.crushables = data.crushables;
    this.combustibles = data.combustibles;
    this.pointSources = data.pointSources;
    this.awardedObjects = data.awardedObjects;
    this.showHealthBars = data.showHealthBars;
    this.destructibleBurnSeconds = data.destructibleBurnSeconds;
    this.flameDamageThisStep = data.flameDamageThisStep;
    this.stepSeconds = data.stepSeconds;
    this.crushed = data.crushed;
    this.crushSpills = data.crushSpills;
    this.liquidElements = data.liquidElements;
    this.lastAutoPaintGeometryRevision = -1;
    this.dirty = data.dirty;
    this.lastScan = data.lastScan;
    this.lastMeasure = data.lastMeasure;
    this.preset = data.preset;
    this.lettersFadeStartedAt = data.lettersFadeStartedAt;
    this.artworkFire.loadState(data.artworkFire);
    this.externalFireElapsed = data.externalFireElapsed;
    this.sourceVehicleId = data.sourceVehicleId;
    this.ignitedRoots = data.ignitedRoots;
    this.selection.invalidate();
    this.artwork.clear();
    this.solidObjects = [];
    this.burnSprites.clear();
    this.textLayers.clear();
    this.fragmentAtlas.clear();
    for (const run of this.runs)
      if (!run.wrapper.isConnected && run.original.isConnected)
        run.original.replaceWith(run.wrapper);
    for (const [element, style] of state.styles) {
      element.style.opacity = style.opacity;
      element.style.scale = style.scale;
      element.style.transform = style.transform;
      element.style.transition = style.transition;
      element.style.transformOrigin = style.transformOrigin;
      if (style.crushed) {
        element.dataset.jrCrushed = '';
        if (style.crushedClasses.length) element.classList.add(...style.crushedClasses);
      } else delete element.dataset.jrCrushed;
    }
    this.burnSurfaces.restoreState(state.burnSurfaces);
    if (state.automaticPaint || this.autoPaint) {
      this.autoPaint?.refresh();
      this.dirty = true;
      this.lastScan = -Infinity;
    }
    const shift = performance.now() - state.at;
    if (this.lettersFadeStartedAt !== null) this.lettersFadeStartedAt += shift;
    if (Number.isFinite(this.lastScan)) this.lastScan += shift;
    if (Number.isFinite(this.lastMeasure)) this.lastMeasure += shift;
    for (const object of this.combustibles.values()) {
      if (object.explodedAt !== null) object.explodedAt += shift;
      if (Number.isFinite(object.lastBlastEmission)) object.lastBlastEmission += shift;
    }
  }

  constructor(
    onImpactOrOptions?: DomCollisionsOptions['onImpact'] | DomCollisionsOptions,
    sceneOffset: () => Vec2 = () => v(),
    damage: VehicleDamage = new VehicleDamage(),
    onCrush?: DomCollisionsOptions['onCrush'],
    onScrape?: DomCollisionsOptions['onScrape'],
    onCombustibleExplosion?: DomCollisionsOptions['onCombustibleExplosion'],
    onDestructibleDestroyed?: DomCollisionsOptions['onDestructibleDestroyed'],
  ) {
    const options: DomCollisionsOptions =
      onImpactOrOptions !== null && typeof onImpactOrOptions === 'object'
        ? onImpactOrOptions
        : {
            onImpact: onImpactOrOptions,
            sceneOffset,
            damage,
            onCrush,
            onScrape,
            onCombustibleExplosion,
            onDestructibleDestroyed,
          };
    this.onImpact = options.onImpact;
    this.sceneOffset = options.sceneOffset ?? (() => v());
    this.damage = options.damage ?? new VehicleDamage();
    this.onCrush = options.onCrush;
    this.onScrape = options.onScrape;
    this.onCombustibleExplosion = options.onCombustibleExplosion;
    this.onDestructibleDestroyed = options.onDestructibleDestroyed;
    this.projection = options.projection ?? identityDocumentProjection;
    this.artwork = new ArtworkLayout(() => {
      this.lastMeasure = -Infinity;
      this.dirty = true;
      this.lastScan = -Infinity;
    }, this.projection);
  }

  private rectInDocument(element: Element, offset: Vec2): Rect {
    return this.projection.viewportRectToDocument(element.getBoundingClientRect(), offset);
  }

  private sourceVehicleId?: string;
  private ignitedRoots = new Set<Element>();
  private onObjectEvent?: (type: 'hit' | 'ignite', element: Element) => void;

  setSourceVehicle(id: string) {
    this.sourceVehicleId = id;
  }

  private notify(type: 'hit' | 'ignite', element?: Element) {
    if (!element) return;
    if (type === 'ignite') {
      if (this.ignitedRoots.has(element)) return;
      this.ignitedRoots.add(element);
    }
    this.onObjectEvent?.(type, element);
  }

  setEvents(events: GameEvents) {
    const context = (element?: Element) => ({
      element,
      objectId: element ? this.selection.playground?.get(element)?.id : undefined,
      vehicleId: this.sourceVehicleId,
    });
    this.onObjectEvent = (type, element) => {
      const rect = this.rectInDocument(element, this.sceneOffset());
      events.emit({
        kind: 'object',
        type,
        point: v(rect.x + rect.width / 2, rect.y + rect.height / 2),
        ...context(element),
      });
    };
    this.onImpact = (impact) => events.emit({ kind: 'impact', impact, ...context(impact.element) });
    this.onScrape = (impact) => events.emit({ kind: 'scrape', impact, ...context(impact.element) });
    this.onCrush = (element, points, point) =>
      events.emit({ kind: 'crush', points, point, ...context(element) });
    this.onCombustibleExplosion = (point, points, element) =>
      events.emit({ kind: 'combustionExplosion', point, points, ...context(element) });
    this.onDestructibleDestroyed = (point, points, element, cause) =>
      events.emit({ kind: 'destructibleDestroyed', point, points, cause, ...context(element) });
  }
  prepare(preset: VehiclePreset) {
    this.preset = preset;
    this.masks.forPreset(preset);
  }
  get totalPoints() {
    let total = 0;
    for (const points of this.pointSources.values()) total += points;
    for (const { spec } of this.selection.playground?.objects ?? []) {
      const preset = typeof spec.trigger === 'object' ? spec.trigger.preset : spec.trigger;
      const when = typeof spec.trigger === 'object' ? spec.trigger.when : undefined;
      if (
        spec.enabled !== false &&
        (preset === 'pickup' || (when ?? (preset === 'parking' ? 'stop' : 'enter')) === 'stop')
      )
        total += spec.points ?? 0;
    }
    return total;
  }
  private pointsFor(element: Element, rect: Rect) {
    let points = this.specFor(element)?.points ?? this.pointSources.get(element);
    if (points === undefined) {
      points = this.specFor(element)?.points ?? objectPoints(element, rect.width, rect.height);
      this.pointSources.set(element, points);
    }
    this.pointSources.set(element, points);
    return points;
  }
  private claimPoints(element: Element, fallback: number) {
    if (this.awardedObjects.has(element)) return 0;
    this.awardedObjects.add(element);
    return this.pointSources.get(element) ?? fallback;
  }
  setShowHealthBars(show: boolean) {
    this.showHealthBars = show;
  }
  setHoveredVehicle(id: string | null) {
    this.hoveredVehicleId = id;
  }
  forgetVehicle(id: string) {
    if (this.hoveredVehicleId === id) this.hoveredVehicleId = null;
  }
  /** Infinity keeps destructible fragments burning for stress tests. */
  setDestructibleBurnSeconds(seconds?: number) {
    this.destructibleBurnSeconds =
      seconds === Infinity || (seconds !== undefined && Number.isFinite(seconds) && seconds > 0)
        ? seconds
        : undefined;
  }
  vehicleMask(preset: VehiclePreset, damage: VehicleDamage = this.damage) {
    return damage.maskFor(this.masks.forPreset(preset));
  }

  /** Dynamic text sprites and masks retained for collision and burning. */
  get managedBytes() {
    let bytes =
      (this.artworkFire.flameExposure.size + this.artworkFire.burning.size) * 48 +
      this.artworkFire.flameGlyphHeat.size * 24 +
      this.crushed.size * 128;
    for (const object of this.combustibles.values()) bytes += 192 + object.alpha.byteLength;
    for (const run of this.runs)
      for (const glyph of run.glyphs) {
        if (run.kind === 'pushable') {
          bytes += 128;
          continue;
        }
        if (glyph.burnFinished) continue;
        const live =
          glyph.fragments?.filter((piece) => !piece.destroyed && !piece.burnFinished) ?? [];
        if (!live.length) continue;
        bytes += (glyph.bitmap?.width ?? 0) * (glyph.bitmap?.height ?? 0) * 4;
        bytes += (glyph.intactBitmap?.width ?? 0) * (glyph.intactBitmap?.height ?? 0) * 4;
        bytes += this.burnSprites.bytesFor(glyph.intactBitmap);
        bytes += this.burnSprites.bytesFor(glyph.bitmap);
        for (const piece of live)
          bytes +=
            160 +
            (piece.fireAlpha?.byteLength ?? 0) +
            (piece.bitmap?.width ?? 0) * (piece.bitmap?.height ?? 0) * 4 +
            this.burnSprites.bytesFor(piece.bitmap);
      }
    return bytes + this.textLayers.bytes + this.fragmentAtlas.bytes;
  }

  /** Document-space boxes shared with the fluid renderer. */
  wallRects(): readonly Rect[] {
    return this.walls.map((wall) => wall.rect);
  }

  drawHealthBars(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
    player?: VehicleEntity,
    renderer?: Renderer,
    otherVehicles: readonly VehicleEntity[] = [],
  ) {
    drawDomHealthBars(
      {
        combustibles: this.combustibles.values(),
        hoveredVehicleId: this.hoveredVehicleId,
        showHealthBars: this.showHealthBars,
      },
      ctx,
      scroll,
      viewport,
      player,
      renderer,
      otherVehicles,
    );
  }

  /** Loudest nearby fire controls one shared looping audio node. */
  burningProximity(point: Vec2): number {
    let burningArea = 0;
    let audibleArea = 0;
    let combustibleLevel = 0;
    const radialPieces = new Set<TextFragment>();
    const addSource = (rect: Rect, opacity: number) => {
      const distance = Math.hypot(
        Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width),
        Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height),
      );
      const area = rect.width * rect.height;
      burningArea += area;
      audibleArea += area * opacity * Math.max(0, 1 - distance / 650);
    };
    for (const run of this.runs) {
      if (!run.graphic) continue;
      for (const glyph of run.glyphs) {
        if (glyph.fireAge === undefined || glyph.burnFinished) continue;
        // Attached SVG ink follows its radial fire clock, which can outlive its first fragment.
        const progress =
          (glyph.fireAge - (glyph.fireSpreadSeconds ?? 0) / 2) /
          Math.max(0.01, glyph.fireBurnSeconds ?? flamethrowerDefaults.burnSeconds);
        addSource(glyph.ink, burnOpacity(progress, 0.78, 1.02));
        for (const piece of glyph.fragments ?? []) if (!piece.detached) radialPieces.add(piece);
      }
    }
    for (const piece of this.artworkFire.burning.keys()) {
      if (piece.destroyed || piece.burnFinished || radialPieces.has(piece)) continue;
      const rect = letterCollisionRect(piece);
      addSource(rect, burnOpacity(piece.burnAmount ?? 0));
    }
    for (const object of this.combustibles.values()) {
      if (
        object.explodedAt !== null ||
        object.health > object.maxHealth * combustibleConfig.smokeFraction
      )
        continue;
      const rect = object.rect;
      const distance = Math.hypot(
        Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width),
        Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height),
      );
      combustibleLevel = Math.max(
        combustibleLevel,
        combustibleAudioLevel(object.health, object.maxHealth) * Math.max(0, 1 - distance / 650),
      );
    }
    const pieceLevel = burningArea
      ? Math.min(0.65, Math.max(0.1, Math.sqrt(burningArea) / 120)) * (audibleArea / burningArea)
      : 0;
    return Math.max(pieceLevel, combustibleLevel);
  }

  /** Cached geometry and pigment sampling: no layout reads in the wheel loop. */
  tirePaintAt(points: readonly Vec2[]): (TirePaintSource | null)[] {
    return tirePaintAt(this.liquidStepState(), points);
  }

  stepElementLiquids(renderer: Renderer, vehicles: readonly VehicleEntity[], seconds: number) {
    stepElementLiquids(this.liquidStepState(), renderer, vehicles, seconds);
  }

  private liquidStepState() {
    return {
      liquidElements: this.liquidElements,
      liquidBackings: this.liquidBackings,
    };
  }

  private clearPaintTransitions() {
    for (const restore of this.paintTransitions.values()) restore();
    this.paintTransitions.clear();
  }
  private clearPaintSurfaces() {
    for (const pool of this.liquidBackings.values()) pool.dispose();
    this.liquidBackings.clear();
  }

  /** Retire displaced letters, then restore the original text nodes. */
  fadeLetters() {
    this.clearPaintSurfaces();
    this.restoreCrushables();
    this.restoreCombustibles();
    if (
      this.lettersFadeStartedAt === null &&
      this.runs.some((run) =>
        run.glyphs.some(
          (glyph) => glyph.detached || glyph.fragments?.some((piece) => piece.detached),
        ),
      )
    )
      this.lettersFadeStartedAt = performance.now();
  }

  private finishLetterReset(now: number) {
    if (this.lettersFadeStartedAt === null || effectResetAlpha(this.lettersFadeStartedAt, now) > 0)
      return;
    this.restoreText();
    this.dirty = true;
    this.lastScan = -Infinity;
  }

  setPlayground(registry: PlaygroundRegistry) {
    const automaticPaint = !!this.autoPaint;
    this.autoPaint?.dispose();
    this.autoPaint = null;
    this.selection.setPlayground(registry);
    if (automaticPaint) this.setAutoPaint(true);
    this.dirty = true;
    this.lastScan = -Infinity;
  }

  private specFor(element?: Element): ObjectSpec | undefined {
    return this.selection.specFor(element);
  }

  private selected(kind: SelectionKind): Element[] {
    return this.selection.selected(kind);
  }

  private burnLifetime(element?: Element): number | undefined {
    const spec = this.specFor(element);
    const capability = spec?.burnable || spec?.combustible;
    return capability && typeof capability === 'object' ? capability.burnSeconds : undefined;
  }

  private capabilityOptions<Key extends 'breakable' | 'burnable' | 'combustible' | 'crushable'>(
    element: Element | undefined,
    key: Key,
  ): Exclude<ObjectSpec[Key], boolean | undefined> | undefined {
    const value = this.specFor(element)?.[key];
    return value && typeof value === 'object'
      ? (value as Exclude<ObjectSpec[Key], boolean | undefined>)
      : undefined;
  }

  private toughness(element?: Element) {
    return Math.sqrt((this.capabilityOptions(element, 'breakable')?.health ?? 100) / 100);
  }

  private burnProfile(
    element: Element | undefined,
    base: Partial<Required<FlamethrowerProfile>>,
  ): Required<FlamethrowerProfile> {
    return { ...flamethrowerDefaults, ...base, ...this.capabilityOptions(element, 'burnable') };
  }

  private liquidOptions(element: Element): LiquidElementOptions | undefined {
    return this.specFor(element)?.liquid || undefined;
  }

  setAutoPaint(enabled: boolean) {
    if (enabled === !!this.autoPaint) return;
    this.autoPaint?.dispose();
    this.autoPaint = enabled
      ? new AutoPaint(
          () => {
            this.dirty = true;
          },
          (element) => this.liquidBackings.get(element)?.readPaintSource()?.color,
          this.selection.playground?.root ?? document,
        )
      : null;
    this.lastAutoPaintGeometryRevision = -1;
    this.dirty = true;
  }

  private restoreCombustibles() {
    for (const object of this.combustibles.values())
      if (object.ownedOpacity !== undefined && object.element.style.opacity === object.ownedOpacity)
        object.element.style.opacity = object.originalOpacity;
    this.combustibles.clear();
    this.dirty = true;
    this.lastScan = -Infinity;
  }

  private restoreCrushable(element: HTMLElement) {
    const original = this.crushed.get(element);
    if (!original) return;
    for (const key of ['scale', 'opacity', 'transform', 'transition', 'transformOrigin'] as const)
      if (original.applied?.[key] !== undefined && element.style[key] === original.applied[key])
        element.style[key] = original[key];
    for (const token of original.classes ?? []) element.classList.remove(token);
    delete element.dataset.jrCrushed;
    this.crushed.delete(element);
    this.crushSpills.delete(element);
  }

  private restoreCrushables() {
    this.crushSpills.clear();
    for (const element of this.crushed.keys()) this.restoreCrushable(element);
  }

  private restoreText() {
    for (const run of this.runs) restoreArtwork(run);
    this.runs = [];
    this.artworkFire.reset();
    this.externalFireElapsed = 0;
    this.burnSprites.clear();
    this.textLayers.clear();
    this.fragmentAtlas.clear();
    this.ignitedRoots.clear();
    this.lettersFadeStartedAt = null;
  }

  private wrapText() {
    const runs = discoverTextArtwork(
      {
        pushable: this.selected('pushable'),
        artwork: this.selected('artwork'),
        hud: new Set(
          this.selection.playground?.objects
            .filter((object) => object.spec.hud)
            .map((object) => object.target),
        ),
      },
      this.artwork.canvas,
    );
    this.runs.push(...runs);
    for (const run of runs)
      if (run.kind === 'destructible' && run.root)
        this.pointsFor(run.root, this.rectInDocument(run.root, this.sceneOffset()));
  }

  private wrapGraphics() {
    const runs = discoverGraphicArtwork(this.selected('artwork'), () => {
      this.dirty = true;
    });
    this.runs.push(...runs);
    for (const run of runs)
      if (run.root && run.graphic)
        this.pointsFor(run.root, this.rectInDocument(run.graphic, this.sceneOffset()));
  }

  private scan(now: number) {
    if (!this.dirty || now - this.lastScan < 250) return;
    const scanStarted = performance.now();
    this.lastScan = now;
    this.dirty = false;
    for (const element of this.crushed.keys())
      if (!element.isConnected) this.restoreCrushable(element);
    const pushable = new Set(this.selected('pushable'));
    const artwork = new Set(this.selected('artwork'));
    this.runs = this.runs.filter((run) => {
      if (
        run.wrapper.isConnected &&
        (!this.selection.playground ||
          (run.kind === 'pushable' ? pushable : artwork).has(run.root!)) &&
        (run.graphic || (run.original as Text).data === run.source)
      )
        return true;
      restoreArtwork(run);
      return false;
    });
    this.wrapText();
    this.wrapGraphics();
    this.walls = this.selected('solid').length
      ? this.selected('solid')
          .filter((element) => !element.closest('[data-jr-embed],[data-jr-text-run]'))
          .map((element) => ({
            element,
            rect: this.rectInDocument(element, this.sceneOffset()),
            viewportAnchored: viewportAnchoredWall(element),
          }))
      : [];
    this.crushables = this.selected('crushable').length
      ? this.selected('crushable')
          .filter(
            (element): element is HTMLElement =>
              element instanceof HTMLElement && !element.closest('[data-jr-embed]'),
          )
          .map((element) => ({
            element,
            rect: this.rectInDocument(element, this.sceneOffset()),
            points: this.pointsFor(element, this.rectInDocument(element, this.sceneOffset())),
          }))
      : [];
    const crushableElements = new Set(this.crushables.map((zone) => zone.element));
    for (const element of this.crushed.keys())
      if (!crushableElements.has(element)) this.restoreCrushable(element);
    {
      const found = new Set<Element>();
      for (const element of this.selected('combustible')) {
        if (!(element instanceof HTMLElement) || element.closest('[data-jr-embed]')) continue;
        found.add(element);
        const previous = this.combustibles.get(element);
        if (previous) {
          const capability = this.specFor(element)?.combustible;
          const health =
            typeof capability === 'object'
              ? (capability.health ?? combustibleConfig.defaultHealth)
              : combustibleConfig.defaultHealth;
          if (health !== previous.maxHealth) {
            previous.health = previous.healthFraction * health;
            previous.maxHealth = health;
          }
          previous.points = this.pointsFor(
            element,
            this.rectInDocument(element, this.sceneOffset()),
          );
          const nextRect = this.rectInDocument(element, this.sceneOffset());
          if (nextRect.width !== previous.rect.width || nextRect.height !== previous.rect.height)
            Object.assign(previous, combustibleMask(element, nextRect.width, nextRect.height));
          previous.origin = plus(
            previous.origin,
            v(nextRect.x - previous.rect.x, nextRect.y - previous.rect.y),
          );
          previous.rect = nextRect;
          continue;
        }
        const rect = this.rectInDocument(element, this.sceneOffset());
        const mask = combustibleMask(element, rect.width, rect.height);
        let ignitionPixel = -1,
          inkCount = 0;
        for (let index = 0; index < mask.alpha.length; index++)
          if (mask.alpha[index] >= 64 && Math.random() * ++inkCount < 1) ignitionPixel = index;
        const origin =
          ignitionPixel >= 0
            ? v(
                rect.x + (((ignitionPixel % mask.pixelWidth) + 0.5) / mask.pixelWidth) * rect.width,
                rect.y +
                  ((Math.floor(ignitionPixel / mask.pixelWidth) + 0.5) / mask.pixelHeight) *
                    rect.height,
              )
            : v(rect.x + rect.width / 2, rect.y + rect.height / 2);
        const maxHealth = Math.max(
          1,
          this.capabilityOptions(element, 'combustible')?.health ?? combustibleConfig.defaultHealth,
        );
        this.combustibles.set(
          element,
          new CombustibleObject(
            element,
            rect,
            maxHealth,
            this.pointsFor(element, rect),
            origin,
            mask,
          ),
        );
      }
      for (const [element, object] of this.combustibles)
        if (!found.has(element)) {
          if (
            object.ownedOpacity !== undefined &&
            object.element.style.opacity === object.ownedOpacity
          )
            object.element.style.opacity = object.originalOpacity;
          this.combustibles.delete(element);
        }
    }
    const paintElements = [
      ...new Set([
        ...this.selected('liquid'),
        ...(this.autoPaint?.elements ?? []).filter(
          (element) => this.specFor(element)?.enabled !== false,
        ),
      ]),
    ];
    const previousLiquids = new Map(this.liquidElements.map((zone) => [zone.element, zone]));
    this.liquidElements = paintElements.map(
      (element) =>
        previousLiquids.get(element) ?? {
          element,
          rect: this.rectInDocument(element, this.sceneOffset()),
          source: null,
          liquidSource: null,
          geometry: null,
        },
    );
    const selectedPaint = new Set(this.liquidElements.map((zone) => zone.element));
    for (const [element, restore] of this.paintTransitions)
      if (!selectedPaint.has(element)) {
        restore();
        this.paintTransitions.delete(element);
      }
    for (const element of selectedPaint)
      if (element instanceof HTMLElement && !this.paintTransitions.has(element))
        this.paintTransitions.set(element, suppressPaintTransitions(element));
    for (const [element, pool] of this.liquidBackings)
      if (!selectedPaint.has(element)) {
        pool.dispose();
        this.liquidBackings.delete(element);
      }
    this.measure();
    this.lastMeasure = now;
    recordDriveTiming('dom.scan', scanStarted);
  }

  private measure() {
    const started = performance.now();
    const offset = this.sceneOffset();
    const transforms = new StopZoneGeometryFrame();
    this.artwork.measure(
      this.runs,
      offset,
      (element) => this.specFor(element),
      (piece) => this.artworkFire.extinguishPiece(piece),
    );
    for (const wall of this.walls) wall.rect = this.rectInDocument(wall.element, offset);
    this.burnSurfaces.sync(
      this.selected('artwork').filter((element) => {
        const spec = this.specFor(element);
        return !!spec?.burnable && !spec.combustible;
      }),
      (element) => ({
        rect: this.rectInDocument(element, offset),
        geometry: measureElementBox(element, offset, this.projection, transforms),
      }),
      (element) => this.burnProfile(element, flamethrowerDefaults),
    );
    const liquidStarted = performance.now();
    const autoPaintRevision = this.autoPaint?.geometryRevision ?? -1;
    for (const zone of this.liquidElements) {
      const rect = this.rectInDocument(zone.element, offset);
      const owned = this.autoPaint?.has(zone.element);
      const sameBounds =
        Math.abs(zone.rect.x - rect.x) < 0.5 &&
        Math.abs(zone.rect.y - rect.y) < 0.5 &&
        Math.abs(zone.rect.width - rect.width) < 0.5 &&
        Math.abs(zone.rect.height - rect.height) < 0.5;
      if (
        owned &&
        zone.geometry &&
        this.lastAutoPaintGeometryRevision === autoPaintRevision &&
        sameBounds
      )
        continue;
      zone.rect = rect;
      const pool = this.liquidBackings.get(zone.element);
      const options = this.liquidOptions(zone.element);
      recordDriveCount('dom paint geometry measures');
      zone.geometry = measurePaintBox(zone.element, offset, this.projection, transforms);
      zone.liquidSource =
        zone.geometry && options
          ? pool
            ? pool.readSource(options)
            : elementLiquidSource(zone.element, options)
          : null;
      zone.source = zone.geometry
        ? options
          ? (zone.liquidSource?.paint ?? null)
          : pool
            ? pool.readPaintSource()
            : elementTirePaint(zone.element)
        : null;
    }
    this.lastAutoPaintGeometryRevision = autoPaintRevision;
    recordDriveTiming('dom.measure.liquid', liquidStarted);
    recordDriveTiming('dom.measure', started);
  }

  private carveInk(glyph: Glyph, piece: TextFragment, point: Vec2, radius: number) {
    if (carveInk(glyph, piece, point, radius / this.toughness(glyph.root))) {
      this.artworkFire.extinguishPiece(piece);
    }
  }

  private blastInk(glyph: Glyph, center: Vec2, radius: number) {
    for (const piece of blastInk(glyph, center, radius / this.toughness(glyph.root))) {
      this.artworkFire.extinguishPiece(piece);
    }
  }

  /** Flame reaches into intact text; loose fragments narrower than the jet let it through. */
  flameContact(
    from: Vec2,
    to: Vec2,
    radius: number,
    seconds: number,
    profile: Required<FlamethrowerProfile>,
  ): Vec2 | null {
    const delta = minus(to, from);
    const length = magnitude(delta);
    const direction = length > 1e-6 ? times(delta, 1 / length) : v();
    const passed = new Set<TextFragment>();
    const finish = (point: Vec2, result: Vec2 | null) => {
      this.burnSurfaces.exposeSegment(from, point, radius, seconds, (element) =>
        this.notify('ignite', element),
      );
      return result;
    };
    while (true) {
      const hit = this.firstProjectileHit(from, to, radius, passed);
      if (!hit) return finish(to, null);
      if (hit.combustible) {
        this.damageCombustible(hit.combustible, 'flame', 1, seconds);
        return finish(hit.point, hit.point);
      }
      const piece = hit.kind === 'destructible' ? hit.piece : undefined;
      if (piece && hit.glyph?.burnable !== false)
        this.artworkFire.directContact(
          piece,
          hit.glyph,
          seconds,
          profile,
          (element, base) => this.burnProfile(element, base),
          (root) => this.notify('ignite', root),
        );
      if (!piece || length < 1e-6) return finish(hit.point, hit.point);
      const shape = piece.detached
        ? letterCollisionRect(piece)
        : (hit.glyph?.ink ?? letterCollisionRect(piece));
      const depth = Math.abs(direction.x) * shape.width + Math.abs(direction.y) * shape.height;
      if (piece.detached && depth <= radius * 2) {
        passed.add(piece);
        continue;
      }
      const tip = plus(hit.point, times(direction, Math.min(radius * 1.5, depth * 0.35)));
      return finish(tip, tip);
    }
  }

  private damageCombustible(
    object: Combustible,
    weapon: 'bullet' | 'rocket' | 'flame',
    multiplier = 1,
    seconds = 0,
  ) {
    if (object.explodedAt !== null || !this.preset) return;
    let damage = combustibleDamage(weapon, this.preset, seconds) * multiplier;
    if (weapon === 'flame') {
      const ignition = this.capabilityOptions(object.element, 'burnable')?.ignitionSeconds;
      if (ignition !== undefined)
        damage =
          (object.maxHealth * (1 - combustibleConfig.ignitionFraction) * seconds * multiplier) /
          Math.max(0.01, ignition);
      const spent = this.flameDamageThisStep.get(object) ?? 0;
      const rate =
        ignition !== undefined
          ? (object.maxHealth * (1 - combustibleConfig.ignitionFraction)) / Math.max(0.01, ignition)
          : combustibleConfig.damagePerSecond;
      damage = Math.min(damage, Math.max(0, rate * this.stepSeconds - spent));
      this.flameDamageThisStep.set(object, spent + damage);
    }
    this.applyCombustibleDamage(object, damage);
  }

  private applyCombustibleDamage(object: Combustible, damage: number) {
    const before = object.stage;
    if (object.damage(damage)) {
      object.originalOpacity = object.element.style.opacity;
      object.ownedOpacity = '0';
      object.element.style.opacity = '0';
    }
    if (before !== 'burning' && object.stage === 'burning') this.notify('ignite', object.element);
  }

  private fireRunEligible(run: TextRun) {
    return (
      run.kind === 'destructible' &&
      (!run.root || this.specFor(run.root)?.burnable !== false) &&
      (!this.selection.playground || !!this.specFor(run.root)?.burnable)
    );
  }

  /** Burning artwork and fuel objects expose nearby materials to the same fire front. */
  burningFireSources(): FireSource[] {
    const sources = this.artworkFire.burningSources();
    for (const object of this.combustibles.values()) {
      if (object.stage !== 'burning') continue;
      const profile = this.burnProfile(object.element, flamethrowerDefaults);
      sources.push(...burningFuelSources(object, fireBehavior(profile)));
    }
    sources.push(...this.burnSurfaces.burningSources());
    return sources;
  }

  /** Transfer heat from any burning material to DOM artwork and fuel objects. */
  exposeToFire(sources: readonly FireSource[], dt: number) {
    if (!sources.length || dt <= 0) {
      this.externalFireElapsed = 0;
      return;
    }
    this.externalFireElapsed += dt;
    if (this.externalFireElapsed < domFireInterval) return;
    dt = this.externalFireElapsed;
    this.externalFireElapsed = 0;
    const index = new FireSourceIndex(sources);
    this.artworkFire.expose(
      index,
      dt,
      this.runs,
      (run) => this.fireRunEligible(run),
      (element, base) => this.burnProfile(element, base),
      (root) => this.notify('ignite', root),
    );
    const fuelExposure = new Map<Combustible, number>();
    for (const object of this.combustibles.values()) {
      if (object.stage === 'burning' || object.explodedAt !== null) continue;
      let heat = 0;
      for (const source of index.near(object.rect))
        heat = Math.max(
          heat,
          fireExposure(
            dt,
            source,
            object.rect,
            this.burnProfile(object.element, flamethrowerDefaults).spreadSeconds,
          ),
        );
      if (heat > 0) fuelExposure.set(object, heat);
    }
    for (const [object, amount] of fuelExposure)
      this.applyCombustibleDamage(object, amount * object.maxHealth);
    this.burnSurfaces.expose(index, dt, (element) => this.notify('ignite', element));
  }

  private advanceBurn(dt: number, renderer: Renderer) {
    const started = performance.now();
    this.burnSurfaces.advance(dt, renderer);
    for (const object of this.combustibles.values())
      advanceDomCombustibleFire(
        object,
        dt,
        renderer,
        this.capabilityOptions(object.element, 'combustible')?.blastRadiusPx,
        (center) =>
          this.onCombustibleExplosion?.(
            center,
            this.claimPoints(object.element, object.points),
            object.element,
          ),
      );
    this.artworkFire.advance(
      dt,
      renderer,
      this.runs,
      (run) => this.fireRunEligible(run),
      (element) => this.burnLifetime(element),
      this.destructibleBurnSeconds,
    );
    recordDriveTiming('dom.burn.advance', started);
  }

  private emitCrushSpill(renderer: Renderer, burst: CrushPaintBurst, seconds: number) {
    for (const deposit of advanceCrushPaintBurst(burst, seconds))
      renderer.emitPaint(
        renderer.worldFromDocument(deposit.point),
        deposit.radiusM,
        deposit.amount,
        deposit.color,
        v(deposit.flowMps.x, -deposit.flowMps.y),
      );
  }
  private advanceCrushSpills(renderer: Renderer, seconds: number) {
    for (const [element, burst] of this.crushSpills) {
      if (!element.isConnected) {
        this.crushSpills.delete(element);
        continue;
      }
      this.emitCrushSpill(renderer, burst, seconds);
      if (burst.age >= burst.duration) this.crushSpills.delete(element);
    }
  }

  /** Advance page objects once before resolving any vehicle contacts. */
  beginStep(renderer: Renderer, dt: number) {
    const now = performance.now();
    this.stepSeconds = dt;
    this.advanceCrushSpills(renderer, dt);
    this.flameDamageThisStep.clear();
    this.finishLetterReset(now);
    this.scan(now);
    if (now - this.lastMeasure > 120) {
      this.measure();
      this.lastMeasure = now;
    }
    // Fixed/sticky UI moves through world coordinates as the camera scrolls.
    // Refresh these few bounds each step, keeping the rest of the page batched.
    const offset = this.sceneOffset();
    for (const wall of this.walls)
      if (wall.viewportAnchored) wall.rect = this.rectInDocument(wall.element, offset);
    for (const object of this.combustibles.values())
      if (object.stage === 'burning')
        this.applyCombustibleDamage(
          object,
          combustibleBurnDownDamage(
            object.maxHealth,
            dt,
            this.burnLifetime(object.element) ?? combustibleConfig.burnDownSeconds,
          ),
        );
    this.advanceBurn(dt, renderer);
    const crushableElements = new Set(this.crushables.map((zone) => zone.element));
    this.solidObjects = this.walls.slice();
    for (const object of this.combustibles.values())
      if (object.explodedAt === null && !crushableElements.has(object.element))
        this.solidObjects.push(object);
  }

  /** Resolve one entity against the already measured DOM scene. */
  stepVehicle(
    sim: Simulation,
    renderer: Renderer,
    containViewport = false,
    damage: VehicleDamage = this.damage,
    vehicleId = 'player',
    intangible = false,
  ) {
    this.sourceVehicleId = vehicleId;
    if (sim.mode !== 'car') return;
    if (sim.car.explodedAt !== null) return;
    const scale = renderer.documentScale();
    const mask = this.vehicleMask(sim.car.preset, damage);
    const center = plus(renderer.documentPoint(sim.body.position), renderer.carVisualOffset(sim));
    const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
    const shape: VehicleShape = {
      center,
      forward,
      side: v(-forward.y, forward.x),
      halfLength: (mask.lengthM * scale) / 2,
      halfWidth: (mask.widthM * scale) / 2,
    };

    resolveVehicleWallContacts({
      sim,
      damage,
      shape,
      mask,
      scale,
      viewport: containViewport
        ? { scroll: renderer.sceneScroll(), ...renderer.viewportSize() }
        : undefined,
      walls: intangible ? [] : this.solidObjects,
      combustibles: this.combustibles,
      onImpact: this.onImpact,
      onScrape: this.onScrape,
      damageCombustible: (object, amount) => this.applyCombustibleDamage(object, amount),
    });
    if (intangible) return;

    crushVehicleTargets({
      targets: this.crushables,
      crushed: this.crushed,
      spills: this.crushSpills,
      shape,
      mask,
      scale,
      projectionScale: this.projection.scale,
      velocity: sim.body.velocity,
      options: (element) => this.capabilityOptions(element, 'crushable'),
      claimPoints: (element, points) => this.claimPoints(element, points),
      emitSpill: (burst) => this.emitCrushSpill(renderer, burst, this.stepSeconds),
      onCrush: this.onCrush,
    });

    strikeVehicleArtwork(
      sim,
      scale,
      shape,
      mask,
      this.runs,
      this.lettersFadeStartedAt !== null,
      (run) => !run.root || this.specFor(run.root)?.solid !== false,
      (element) => this.toughness(element),
      (run) => this.artwork.bounds(run),
    );
  }

  /** Advance loose text once, after all cars have had a chance to strike it. */
  endStep(dt: number, attractor: AttractorField | null = null) {
    const started = performance.now();
    const wallRects = this.walls.map((wall) => wall.rect);
    const advance = (body: LetterMotion, pushable: boolean) => {
      if (!body.detached && !(attractor && pushable)) {
        if (body.impactCooldown > 0) body.impactCooldown = Math.max(0, body.impactCooldown - dt);
        return;
      }
      attractPiece(body, attractor, dt, pushable);
      advanceLetterAgainstWalls(body, dt, wallRects);
    };
    for (const run of this.runs)
      for (const glyph of run.glyphs) {
        if (glyph.burnFinished) continue;
        if (run.kind === 'pushable') advance(glyph, true);
        else
          for (const body of glyph.fragments ?? [])
            if (!body.destroyed && !body.burnFinished) advance(body, false);
      }
    const completedRoots = new Map<Element, boolean>();
    for (const run of this.runs) {
      const root = run.root;
      if (run.kind !== 'destructible' || !root || this.awardedObjects.has(root)) continue;
      if (completedRoots.get(root) === false) continue;
      completedRoots.set(
        root,
        run.glyphs.every(
          (glyph) =>
            glyph.burnFinished ||
            (glyph.fragments?.length &&
              glyph.fragments.every((piece) => piece.destroyed || piece.burnFinished)),
        ),
      );
    }
    for (const [root, complete] of completedRoots) {
      if (!complete) continue;
      const rect = this.rectInDocument(root, this.sceneOffset());
      this.onDestructibleDestroyed?.(
        v(rect.x + rect.width / 2, rect.y + rect.height / 2),
        this.claimPoints(root, this.pointsFor(root, rect)),
        root,
        this.artworkFire.burned.has(root) ? 'burnout' : 'break',
      );
    }
    recordDriveTiming('dom.pieces.step', started);
  }

  /** Capture live destroyable silhouettes once; the flash itself runs in WebGL. */
  paintTargetMask(ctx: CanvasRenderingContext2D, scroll: Vec2) {
    drawDomTargetMask(ctx, scroll, {
      crushables: this.crushables,
      crushed: this.crushed,
      combustibles: this.combustibles.values(),
      runs: this.runs,
    });
  }

  /** Advance one vehicle against this scene. */
  step(
    sim: Simulation,
    renderer: Renderer,
    dt: number,
    containViewport = false,
    damage: VehicleDamage = this.damage,
  ) {
    this.beginStep(renderer, dt);
    this.stepVehicle(sim, renderer, containViewport, damage);
    this.endStep(dt);
  }

  private firstProjectileHit(
    from: Vec2,
    to: Vec2,
    radius: number,
    ignoredPieces?: ReadonlySet<TextFragment>,
  ): ProjectileHit | null {
    this.scan(performance.now());
    return firstDomProjectileHit(
      { walls: this.walls, combustibles: this.combustibles.values(), runs: this.runs },
      from,
      to,
      radius,
      ignoredPieces,
    );
  }

  /** Read-only hit query so the world can compare page objects with vehicles. */
  projectileHit(from: Vec2, to: Vec2, radius: number): ProjectileHit | null {
    return this.firstProjectileHit(from, to, radius);
  }

  /** Bullets stop at the first object and carve a small local hole in destructible text. */
  bulletImpact(from: Vec2, to: Vec2, radius: number, knownHit?: ProjectileHit): Vec2 | null {
    const hit = knownHit ?? this.firstProjectileHit(from, to, radius);
    if (!hit) return null;
    if (hit.kind === 'wall') return hit.point;
    this.notify('hit', hit.combustible?.element ?? hit.glyph?.root);
    if (hit.combustible) this.damageCombustible(hit.combustible, 'bullet');
    const travel = v(to.x - from.x, to.y - from.y);
    const length = magnitude(travel);
    const forward = length > 0 ? times(travel, 1 / length) : v(1, 0);
    if (hit.kind === 'pushable' && hit.glyph)
      hitLetter(hit.glyph, times(forward, 260), forward, (Math.random() - 0.5) * 5);
    if (hit.kind === 'destructible' && hit.glyph && hit.glyph.breakable !== false && hit.piece) {
      this.carveInk(
        hit.glyph,
        hit.piece,
        plus(hit.point, times(forward, radius * 0.25)),
        Math.max(4.2, radius * 1.9),
      );
    }
    return hit.point;
  }

  arcTargets(center: Vec2, radius: number) {
    const targets: { key: unknown; point: Vec2; bounds: Rect }[] = [];
    for (const run of this.runs)
      for (const glyph of run.glyphs) {
        if (glyph.burnFinished) continue;
        const bodies =
          run.kind === 'pushable'
            ? [glyph]
            : glyphFragments(glyph).filter((p) => !p.destroyed && !p.burnFinished);
        let nearest: Vec2 | null = null,
          nearestBounds: Rect | null = null,
          distance = Infinity;
        for (const body of bodies) {
          const rect = letterCollisionRect(body);
          const point = v(
            Math.max(rect.x, Math.min(rect.x + rect.width, center.x)),
            Math.max(rect.y, Math.min(rect.y + rect.height, center.y)),
          );
          const d = magnitude(minus(point, center));
          if (d <= radius && d < distance) {
            nearest = point;
            nearestBounds = rect;
            distance = d;
          }
        }
        if (nearest && nearestBounds)
          targets.push({ key: glyph, point: nearest, bounds: nearestBounds });
      }
    return targets;
  }

  /** Sweep the rocket, then impulse nearby pushable and destructible debris. */
  rocketImpact(
    from: Vec2,
    to: Vec2,
    radius: number,
    strength = 1,
    knownHit?: ProjectileHit,
  ): Vec2 | null {
    const hit = knownHit ?? this.firstProjectileHit(from, to, radius);
    if (!hit) return null;
    if (hit.kind !== 'wall') this.applyAreaImpact(hit.point, rocketAreaImpact(strength));
    return hit.point;
  }

  /** Shared response: preserve authored capabilities while damage, heat and impulse vary. */
  applyAreaImpact(point: Vec2, profile: AreaImpact, affected = new Set<unknown>()) {
    applyDomAreaImpact(
      point,
      profile,
      affected,
      {
        combustibles: this.combustibles.values(),
        runs: this.runs,
        burning: this.artworkFire.burning,
        flameExposure: this.artworkFire.flameExposure,
      },
      {
        damageCombustible: (object, multiplier) =>
          this.damageCombustible(object, 'rocket', multiplier),
        notify: (type, element) => this.notify(type, element),
        burnProfile: (element, fallback) => this.burnProfile(element, fallback),
        blastInk: (glyph, center, radius) => this.blastInk(glyph, center, radius),
        carveInk: (glyph, piece, center, radius) => this.carveInk(glyph, piece, center, radius),
      },
    );
  }

  /** Called inside the renderer's document-clipped canvas pass. */
  draw(ctx: CanvasRenderingContext2D, scroll: Vec2, viewport: { width: number; height: number }) {
    const started = performance.now();
    this.finishLetterReset(performance.now());
    drawDomArtwork(ctx, scroll, viewport, {
      crushed: this.crushed.keys(),
      hasCrushedPaint: (element) =>
        !!this.capabilityOptions(element, 'crushable')?.crushedPaintColor,
      projection: this.projection,
      offset: this.sceneOffset(),
      runs: this.runs,
      layout: (run) => this.artwork.bounds(run),
      burnSprites: this.burnSprites,
      textLayers: this.textLayers,
      fragmentAtlas: this.fragmentAtlas,
      fade: effectResetAlpha(this.lettersFadeStartedAt, performance.now()),
    });
    recordDriveTiming('dom.pieces.draw', started);
  }

  /** Debug view of the boxes and the same alpha silhouette used for contacts. */
  drawDebug(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    renderer: Renderer,
    damage: VehicleDamage = this.damage,
  ) {
    drawDomCollisionDebug(
      {
        walls: this.walls,
        liquidElements: this.liquidElements,
        combustibles: this.combustibles.values(),
        runs: this.runs,
        autoPaintElements: this.autoPaint?.elements,
        mask: this.vehicleMask(sim.car.preset, damage),
      },
      ctx,
      sim,
      renderer,
    );
  }

  /** Restore only this object's owned presentation, fragments, fire and paint deformation. */
  resetObject(id: string) {
    const target = this.selection.playground?.objects.find((object) => object.id === id)?.target;
    if (!target) return false;
    this.runs = this.runs.filter((run) => {
      if (run.root !== target) return true;
      for (const glyph of run.glyphs) {
        this.artworkFire.removeGlyph(glyph);
      }
      restoreArtwork(run);
      return false;
    });
    this.artworkFire.burned.delete(target);
    this.ignitedRoots.delete(target);
    const combustible = this.combustibles.get(target);
    if (combustible) {
      if (
        combustible.ownedOpacity !== undefined &&
        target instanceof HTMLElement &&
        target.style.opacity === combustible.ownedOpacity
      )
        target.style.opacity = combustible.originalOpacity;
      this.flameDamageThisStep.delete(combustible);
      this.combustibles.delete(target);
    }
    this.liquidBackings.get(target)?.dispose();
    this.liquidBackings.delete(target);
    if (target instanceof HTMLElement) {
      this.restoreCrushable(target);
      this.crushSpills.delete(target);
      this.paintTransitions.get(target)?.();
      this.paintTransitions.delete(target);
    }
    this.awardedObjects.delete(target);
    this.pointSources.delete(target);
    this.walls = this.walls.filter((wall) => wall.element !== target);
    this.solidObjects = this.solidObjects.filter((wall) => wall.element !== target);
    this.crushables = this.crushables.filter((object) => object.element !== target);
    this.liquidElements = this.liquidElements.filter((object) => object.element !== target);
    this.artwork.invalidate();
    this.dirty = true;
    this.lastScan = this.lastMeasure = -Infinity;
    return true;
  }

  reset() {
    this.clearPaintSurfaces();
    this.clearPaintTransitions();
    this.restoreCrushables();
    this.restoreCombustibles();
    this.restoreText();
    this.burnSurfaces.reset();
    this.awardedObjects.clear();
    this.pointSources.clear();
    this.dirty = true;
    this.lastScan = -Infinity;
  }

  destroy() {
    this.artwork.dispose();
    this.autoPaint?.dispose();
    this.autoPaint = null;
    this.selection.dispose();
    this.clearPaintSurfaces();
    this.clearPaintTransitions();
    this.restoreCrushables();
    this.restoreCombustibles();
    this.restoreText();
    this.burnSurfaces.reset();
    this.walls = [];
    this.liquidElements = [];
  }
}
