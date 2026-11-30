import {
  Body,
  clamp,
  magnitude,
  minus,
  plus,
  rotate,
  times,
  v,
  type Vec2,
  type Simulation,
} from '../../vehicle/simulation';
import { vehicleLightMounts } from '../../vehicle/presets';
import { wheelVisualSize } from '../../vehicle/wheel-visual';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import type { VehicleDamage } from '../../physics/vehicle/vehicle-damage';
import { vehicleImageFootprint } from '../../vehicle/image-footprint';
import { createVehicleShadow } from './vehicle-shadow';
import { clipSideWeaponPanels } from '../weapons/side-weapon-mount';
import { recordDriveCount, recordDriveTiming } from '../performance';
import { cloneState } from '../../state/clone-state';
import type { RenderCamera } from '../scene/render-camera';
import { vehicleMarkerLayout } from './vehicle-marker';
import { VehiclePickupLayer } from './vehicle-pickup-layer';
import { topViewportInset } from '../scene/viewport-occlusion';

/** Vehicle artwork, suspension pose and reusable image/shadow materials. */
export class VehiclePainter {
  constructor(private readonly camera: RenderCamera) {}
  private pickupLayer: VehiclePickupLayer | null = null;
  dispose() {
    this.pickupLayer?.dispose();
  }
  captureState() {
    return cloneState({
      previousCarVelocity: this.previousCarVelocity,
      poseOffset: this.poseOffset,
      poseVelocity: this.poseVelocity,
      poseForce: this.poseForce,
      wheelPhase: this.wheelPhase,
    });
  }
  restoreState(data: ReturnType<VehiclePainter['captureState']>) {
    const restored = cloneState(data);
    this.previousCarVelocity = restored.previousCarVelocity;
    this.poseOffset = restored.poseOffset;
    this.poseVelocity = restored.poseVelocity;
    this.poseForce = restored.poseForce;
    this.wheelPhase = restored.wheelPhase;
    this.clearMaterials();
  }
  private clearMaterials() {
    this.pickupLayer?.reset();
    this.carImages.clear();
    this.pickupFallbacks = new WeakMap();
    this.pristineShadows = new WeakMap();
    this.deformedShadows = new WeakMap();
  }
  reset() {
    this.pickupLayer?.reset();
    this.markers = [];
    this.previousCarVelocity = null;
    this.poseOffset = v();
    this.poseVelocity = v();
    this.poseForce = v();
    this.wheelPhase = [0, 0, 0, 0];
  }

  private carImages = new Map<string, HTMLImageElement>();
  private pickupFallbacks = new WeakMap<
    VehicleEntity,
    { revision: string; canvas: HTMLCanvasElement }
  >();

  private pristineShadows = new WeakMap<
    HTMLImageElement,
    Map<string, ReturnType<typeof createVehicleShadow>>
  >();

  private deformedShadows = new WeakMap<
    VehicleDamage,
    { image: HTMLImageElement; key: string; shadow: ReturnType<typeof createVehicleShadow> }
  >();

  private previousCarVelocity: Vec2 | null = null;

  private poseOffset = v();

  private poseVelocity = v();

  private poseForce = v();

  private wheelPhase = [0, 0, 0, 0];

  /** The sprite's restrained suspension offset in document pixels. */
  carVisualOffset(sim: Simulation): Vec2 {
    return times(
      rotate(v(this.poseOffset.x, -this.poseOffset.y), -sim.body.angle),
      this.camera.zoom,
    );
  }

  updateCarPose(sim: Simulation, dt: number) {
    if (sim.mode !== 'car') {
      this.previousCarVelocity = null;
      this.poseOffset = v();
      this.poseVelocity = v();
      this.poseForce = v();
      return;
    }
    const velocity = sim.body.velocity;
    const worldAcceleration = this.previousCarVelocity
      ? times(minus(velocity, this.previousCarVelocity), 1 / Math.max(dt, 1e-4))
      : v();
    this.previousCarVelocity = { ...velocity };
    const localAcceleration = rotate(worldAcceleration, -sim.body.angle);
    const response = 1 - Math.exp(-dt / 0.11);
    this.poseForce = plus(
      this.poseForce,
      times(
        minus(
          v(clamp(localAcceleration.x, -15, 15), clamp(localAcceleration.y, -15, 15)),
          this.poseForce,
        ),
        response,
      ),
    );
    // Keep the photographed arches centered on their contact patches. A
    // sideways body translation makes one tire vanish while the other sticks
    // out; lateral load is conveyed by the shadow instead.
    const target = v(clamp(-this.poseForce.x * 0.006, -0.055, 0.055), 0);
    const spring = 65,
      damping = 15;
    this.poseVelocity = plus(
      this.poseVelocity,
      times(
        minus(times(minus(target, this.poseOffset), spring), times(this.poseVelocity, damping)),
        dt,
      ),
    );
    this.poseOffset = plus(this.poseOffset, times(this.poseVelocity, dt));
    sim.car.tires.forEach((tire, index) => {
      this.wheelPhase[index] =
        (this.wheelPhase[index] +
          (dt * Math.abs(tire.wheelSurfaceSpeedMps)) /
            Math.max(0.18, sim.car.preset.geometry.tireLengthM * 0.45)) %
        1;
    });
  }

  line(c: CanvasRenderingContext2D, a: Vec2, b: Vec2, color: string, width = 1) {
    const p = this.camera.screen(a),
      q = this.camera.screen(b);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(q.x, q.y);
    c.stroke();
  }

  private outline(c: CanvasRenderingContext2D, points: Vec2[], color: string) {
    c.beginPath();
    points.forEach((point, index) => {
      const p = this.camera.screen(point);
      if (index) c.lineTo(p.x, p.y);
      else c.moveTo(p.x, p.y);
    });
    c.closePath();
    c.fillStyle = `${color}15`;
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.stroke();
  }

  imageFor(preset: Simulation['car']['preset']) {
    const source = preset.image?.src;
    if (!source) return null;
    let image = this.carImages.get(source);
    if (!image) {
      image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = source;
      this.carImages.set(source, image);
    }
    return image.complete && image.naturalWidth ? image : null;
  }

  imageLoadState(preset: Simulation['car']['preset']): 'ready' | 'loading' | 'failed' {
    const source = preset.image?.src;
    if (!source) return 'ready';
    if (this.imageFor(preset)) return 'ready';
    return this.carImages.get(source)?.complete ? 'failed' : 'loading';
  }

  private markers: {
    vehicle: VehicleEntity;
    x: number;
    y: number;
    width: number;
    height: number;
  }[] = [];
  private markerInset = {
    x: NaN,
    scrollX: NaN,
    scrollY: NaN,
    width: NaN,
    height: NaN,
    at: 0,
    value: 8,
  };

  private topMarkerInset(position: Vec2): number {
    if (!this.camera.overlay || position.y >= this.camera.height / 2) return 8;
    const scale = this.camera.regionScale;
    const x = clamp(
      vehicleMarkerLayout(position, this.camera).center.x * scale,
      1,
      window.innerWidth - 1,
    );
    const now = performance.now();
    const cache = this.markerInset;
    if (
      now - cache.at > 200 ||
      Math.abs(x - cache.x) > 24 ||
      cache.scrollX !== window.scrollX ||
      cache.scrollY !== window.scrollY ||
      cache.width !== window.innerWidth ||
      cache.height !== window.innerHeight
    )
      this.markerInset = {
        x,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        width: window.innerWidth,
        height: window.innerHeight,
        at: now,
        value: topViewportInset(document, x, window.innerHeight),
      };
    return this.markerInset.value / scale;
  }

  markerAt(point: Vec2) {
    return (
      [...this.markers]
        .reverse()
        .find(
          (marker) => Math.hypot(point.x - marker.x, point.y - marker.y) <= marker.width / 2 + 3,
        )?.vehicle ?? null
    );
  }

  drawVehicleMarkers(
    c: CanvasRenderingContext2D,
    vehicles: readonly VehicleEntity[],
    enabled: boolean,
  ) {
    this.markers = [];
    if (!enabled) return;
    for (const vehicle of vehicles) {
      const { sim } = vehicle;
      if (sim.mode !== 'car' || sim.car.explodedAt !== null) continue;
      const position = plus(
        this.camera.screen(sim.body.position),
        vehicle === vehicles[0] ? this.carVisualOffset(sim) : v(),
      );
      const half =
        Math.max(sim.car.preset.geometry.lengthM, sim.car.preset.geometry.widthM) *
        this.camera.zoom *
        0.5;
      if (
        position.x + half >= 0 &&
        position.x - half <= this.camera.width &&
        position.y + half >= 0 &&
        position.y - half <= this.camera.height
      )
        continue;
      const marker = vehicleMarkerLayout(position, this.camera, this.topMarkerInset(position));
      const { width, height } = marker;
      const { x, y } = marker.center;
      this.markers.push({ vehicle, x, y, width, height });
      c.save();
      c.translate(x, y);
      c.shadowColor = '#00000030';
      c.shadowBlur = 10;
      c.shadowOffsetY = 2;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(0, 0, width / 2, 0, Math.PI * 2);
      c.fill();
      c.shadowColor = 'transparent';
      c.strokeStyle = '#19212640';
      c.lineWidth = 1;
      c.stroke();

      const image = this.imageFor(sim.car.preset);
      c.save();
      c.rotate(-sim.body.angle);
      if (image) {
        const footprint = vehicleImageFootprint(
          sim.car.preset,
          image.naturalWidth,
          image.naturalHeight,
        );
        const size = 35;
        const narrow = (size * footprint.widthM) / footprint.lengthM;
        c.drawImage(
          image,
          footprint.source.x,
          footprint.source.y,
          footprint.source.width,
          footprint.source.height,
          -size / 2,
          -narrow / 2,
          size,
          narrow,
        );
      } else {
        c.fillStyle = '#192126';
        c.beginPath();
        c.roundRect(-13, -5, 26, 10, 5);
        c.fill();
      }
      c.restore();

      const { left, right, tip } = marker;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(left.x, left.y);
      c.lineTo(tip.x, tip.y);
      c.lineTo(right.x, right.y);
      c.closePath();
      c.fill();
      c.strokeStyle = '#19212640';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(left.x, left.y);
      c.lineTo(tip.x, tip.y);
      c.lineTo(right.x, right.y);
      c.stroke();
      c.restore();
    }
  }

  private shadowFor(
    preset: Simulation['car']['preset'],
    damage: VehicleDamage | null,
    shadowRatio: number,
  ) {
    const image = this.imageFor(preset);
    if (!image) return null;
    const footprint = vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight);
    const deformed = damage?.spriteFor(image, footprint) ?? null;
    const shadowZoom = Math.max(1, Math.round(this.camera.zoom / 2) * 2);
    const key =
      `${JSON.stringify(preset.image?.crop)}|${preset.image?.scale}|` +
      `${preset.geometry.lengthM}:${preset.geometry.widthM}|${shadowZoom}:${shadowRatio}`;
    if (damage && deformed) {
      const damageKey = `${key}|${damage.geometryRevision}`;
      const cached = this.deformedShadows.get(damage);
      if (cached?.image === image && cached.key === damageKey) return cached.shadow;
      recordDriveCount('shadow rebuilds');
      const shadow = createVehicleShadow(image, preset, deformed, shadowZoom, shadowRatio);
      this.deformedShadows.set(damage, { image, key: damageKey, shadow });
      return shadow;
    }
    let variants = this.pristineShadows.get(image);
    if (!variants) {
      variants = new Map();
      this.pristineShadows.set(image, variants);
    }
    let shadow = variants.get(key);
    if (!shadow) {
      recordDriveCount('shadow rebuilds');
      shadow = createVehicleShadow(image, preset, deformed, shadowZoom, shadowRatio);
      variants.set(key, shadow);
      if (variants.size > 12) variants.delete(variants.keys().next().value!);
    }
    return shadow;
  }

  private vehicleBodyPath(
    c: CanvasRenderingContext2D,
    length: number,
    width: number,
    radius: number,
    damage: VehicleDamage | null,
  ) {
    if (!damage?.hasDamage) {
      c.roundRect(-length / 2, -width / 2, length, width, radius);
      return;
    }
    const cornerRadius = Math.min(radius, width / 2);
    const corners = [
      { x: length / 2 - cornerRadius, y: -width / 2 + cornerRadius, start: -Math.PI / 2 },
      { x: length / 2 - cornerRadius, y: width / 2 - cornerRadius, start: 0 },
      { x: -length / 2 + cornerRadius, y: width / 2 - cornerRadius, start: Math.PI / 2 },
      { x: -length / 2 + cornerRadius, y: -width / 2 + cornerRadius, start: Math.PI },
    ];
    let first = true;
    for (const corner of corners)
      for (let index = 0; index <= 8; index++) {
        const angle = corner.start + (index * Math.PI) / 16;
        const raw = v(
          corner.x + Math.cos(angle) * cornerRadius,
          corner.y + Math.sin(angle) * cornerRadius,
        );
        const warped = damage.point(times(raw, 1 / this.camera.zoom));
        const x = warped.x * this.camera.zoom,
          y = warped.y * this.camera.zoom;
        if (first) {
          c.moveTo(x, y);
          first = false;
        } else c.lineTo(x, y);
      }
    c.closePath();
  }

  carGround(
    c: CanvasRenderingContext2D,
    sim: Simulation,
    damage: VehicleDamage | null,
    shadowRatio: number,
    shadowsEnabled: boolean,
  ) {
    const drawStarted = performance.now();
    const body = sim.body,
      geometry = sim.car.preset.geometry;
    const center = this.camera.screen(body.position);
    const length = geometry.lengthM * this.camera.zoom,
      width = geometry.widthM * this.camera.zoom;
    const load = clamp(magnitude(this.poseForce) / 13, 0, 1);
    const opacity = c.globalAlpha;
    c.save();
    c.translate(center.x, center.y);
    c.rotate(-body.angle);
    c.save();
    c.translate(
      -this.poseOffset.x * this.camera.zoom * 0.2 + 2,
      this.poseOffset.y * this.camera.zoom * 0.2 + 4,
    );
    const silhouette = shadowsEnabled ? this.shadowFor(sim.car.preset, damage, shadowRatio) : null;
    if (silhouette) {
      const shadowLength = silhouette.lengthM * this.camera.zoom;
      const shadowWidth = silhouette.widthM * this.camera.zoom;
      const ratio = this.camera.zoom / silhouette.pixelsPerMeter;
      const paint = (sprite: NonNullable<typeof silhouette.soft>, offsetY: number) => {
        const padding = sprite.padding * ratio;
        recordDriveCount('shadow composites');
        c.drawImage(
          sprite.canvas,
          -shadowLength / 2 - padding,
          -shadowWidth / 2 + offsetY - padding,
          shadowLength + padding * 2,
          shadowWidth + padding * 2,
        );
      };
      c.globalAlpha = opacity * (0.43 + load * 0.05);
      if (silhouette.soft) paint(silhouette.soft, 3);
      c.globalAlpha = opacity * 0.14;
      if (silhouette.close) paint(silhouette.close, 2);
    } else if (shadowsEnabled) {
      c.fillStyle = `rgba(13, 20, 20, ${0.18 + load * 0.045})`;
      c.shadowColor = 'rgba(8, 14, 16, 0.43)';
      c.shadowBlur = 12 + load * 5;
      c.shadowOffsetY = 2;
      c.beginPath();
      const visual = sim.car.preset.visual;
      const bodyWidth = visual ? width * 0.86 : width * 0.84;
      const radius = visual
        ? visual.shape === 'suv'
          ? 9
          : visual.shape === 'supercar'
            ? 24
            : 19
        : width * 0.34;
      this.vehicleBodyPath(c, visual ? length : length * 0.96, bodyWidth, radius, damage);
      c.fill();
    }
    c.restore();

    sim.car.tires.forEach((tire, index) => {
      const visual = wheelVisualSize(sim.car.preset);
      const tireLength = visual.length * this.camera.zoom;
      const tireWidth = visual.width * this.camera.zoom;
      c.save();
      c.translate(tire.local.x * this.camera.zoom, -tire.local.y * this.camera.zoom);
      c.rotate(-tire.angle);
      c.fillStyle = '#121719';
      c.beginPath();
      c.roundRect(
        -tireLength / 2,
        -tireWidth / 2,
        tireLength,
        tireWidth,
        Math.min(3.5, tireWidth * 0.33),
      );
      c.fill();
      c.save();
      c.beginPath();
      c.roundRect(
        -tireLength / 2 + 1,
        -tireWidth / 2 + 1,
        tireLength - 2,
        tireWidth - 2,
        Math.min(3, tireWidth * 0.3),
      );
      c.clip();
      const phase = this.wheelPhase[index] ?? 0;
      const blur = tire.spinning ? 1 : clamp(magnitude(body.velocity) / 24, 0, 0.65);
      const spacing = Math.max(4.2, tireLength / 4);
      c.strokeStyle = tire.spinning ? 'rgba(170, 181, 178, 0.38)' : 'rgba(125, 139, 137, 0.34)';
      c.lineWidth = tire.spinning ? 2 : 1.25;
      for (let i = -3; i <= 4; i++) {
        const x = i * spacing + phase * spacing;
        c.beginPath();
        c.moveTo(x - blur * 2, -tireWidth * 0.31);
        c.lineTo(x + blur * 2, tireWidth * 0.31);
        c.stroke();
      }
      if (blur > 0.2) {
        c.fillStyle = `rgba(137, 150, 147, ${0.08 + blur * 0.1})`;
        c.fillRect(-tireLength * 0.4, -tireWidth * 0.09, tireLength * 0.8, tireWidth * 0.18);
      }
      c.restore();
      c.strokeStyle = 'rgba(6, 10, 11, 0.8)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.roundRect(
        -tireLength / 2,
        -tireWidth / 2,
        tireLength,
        tireWidth,
        Math.min(3.5, tireWidth * 0.33),
      );
      c.stroke();
      c.restore();
    });
    c.restore();
    recordDriveTiming('vehicle.ground', drawStarted);
  }

  car(
    c: CanvasRenderingContext2D,
    body: Body,
    sim: Simulation,
    damage: VehicleDamage | null,
    sideOpen: number,
    vehicle?: VehicleEntity,
  ) {
    const preset = sim.car.preset;
    const geometry = preset.geometry;
    const image = this.imageFor(preset);
    if (vehicle && !this.pickupLayer) this.pickupLayer = new VehiclePickupLayer();
    if (image) {
      const center = this.camera.screen(body.position);
      const footprint = vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight);
      const damaged = damage?.spriteFor(image, footprint);
      c.save();
      c.translate(center.x, center.y);
      c.rotate(-body.angle);
      clipSideWeaponPanels(
        c,
        preset,
        this.camera.zoom,
        footprint.lengthM,
        footprint.widthM,
        sideOpen,
        vehicle?.pickupEffect.active.length ? footprint.lengthM * 0.25 : 0,
      );
      const shimmer =
        vehicle?.pickupEffect.active.length &&
        this.pickupLayer?.draw(
          c,
          vehicle,
          damaged ?? image,
          damaged ? { x: 0, y: 0, width: damaged.width, height: damaged.height } : footprint.source,
          `${damage?.geometryRevision ?? 0}:${JSON.stringify(footprint.source)}`,
          footprint.lengthM * this.camera.zoom,
          footprint.widthM * this.camera.zoom,
          vehicle.pickupEffect.active,
          footprint.lengthM,
        );
      if (shimmer) {
        c.restore();
        return;
      }
      if (damaged)
        c.drawImage(
          damaged,
          (-footprint.lengthM * this.camera.zoom) / 2,
          (-footprint.widthM * this.camera.zoom) / 2,
          footprint.lengthM * this.camera.zoom,
          footprint.widthM * this.camera.zoom,
        );
      else
        c.drawImage(
          image,
          footprint.source.x,
          footprint.source.y,
          footprint.source.width,
          footprint.source.height,
          (-footprint.lengthM * this.camera.zoom) / 2,
          (-footprint.widthM * this.camera.zoom) / 2,
          footprint.lengthM * this.camera.zoom,
          footprint.widthM * this.camera.zoom,
        );
      recordDriveCount('vehicle sprites');
      c.restore();
      return;
    }
    if (vehicle?.pickupEffect.active.length) {
      const length = geometry.lengthM * this.camera.zoom;
      const width = geometry.widthM * this.camera.zoom;
      const revision = `${preset.id}:${this.camera.zoom}:${damage?.geometryRevision ?? 0}:${JSON.stringify(preset.visual)}`;
      let cached = this.pickupFallbacks.get(vehicle);
      if (!cached || cached.revision !== revision) {
        const canvas = document.createElement('canvas');
        const rasterScale = 384 / Math.max(length, width);
        canvas.width = Math.max(1, Math.ceil(length * rasterScale));
        canvas.height = Math.max(1, Math.ceil(width * rasterScale));
        const local = canvas.getContext('2d');
        if (local) {
          const center = this.camera.screen(body.position);
          local.scale(canvas.width / length, canvas.height / width);
          local.translate(length / 2, width / 2);
          local.rotate(body.angle);
          local.translate(-center.x, -center.y);
          this.car(local, body, sim, damage, sideOpen);
          cached = { revision, canvas };
          this.pickupFallbacks.set(vehicle, cached);
        }
      }
      if (cached) {
        const center = this.camera.screen(body.position);
        c.save();
        c.translate(center.x, center.y);
        c.rotate(-body.angle);
        const drawn = this.pickupLayer?.draw(
          c,
          vehicle,
          cached.canvas,
          { x: 0, y: 0, width: cached.canvas.width, height: cached.canvas.height },
          revision,
          length,
          width,
          vehicle.pickupEffect.active,
          geometry.lengthM,
        );
        c.restore();
        if (drawn) return;
      }
    }
    if (preset.visual) {
      this.styledCar(c, body, sim, damage);
      return;
    }
    const halfLength = geometry.lengthM / 2,
      halfWidth = geometry.widthM / 2;
    const corners = [
      v(-halfLength, -halfWidth),
      v(halfLength, -halfWidth),
      v(halfLength, halfWidth),
      v(-halfLength, halfWidth),
    ].map((p) => body.world(p));
    this.outline(c, corners, '#8ce6c5');
    this.line(
      c,
      body.world(v(geometry.wheelbaseM / 4, -geometry.trackWidthM / 2)),
      body.world(v(geometry.wheelbaseM / 4, geometry.trackWidthM / 2)),
      '#8ce6c5',
      2,
    );
    this.center(c, body, '#8ce6c5');
  }

  exhaustOutlets(sim: Simulation): Vec2[] {
    const preset = sim.car.preset;
    const image = this.imageFor(preset);
    const length = image
      ? vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight).lengthM
      : preset.geometry.lengthM;
    const layout = preset.exhaust.layout;
    const spread = preset.geometry.widthM * 0.3;
    const outlets =
      layout === 'left-right'
        ? [-spread, spread]
        : layout === 'left'
          ? [-spread]
          : layout === 'right'
            ? [spread]
            : [0];
    return outlets.map((y) => v(-length / 2 - 0.025, y));
  }

  exhaust(c: CanvasRenderingContext2D, sim: Simulation) {
    const center = this.camera.screen(sim.body.position);
    c.save();
    c.translate(center.x, center.y);
    c.rotate(-sim.body.angle);
    const outlets = this.exhaustOutlets(sim);
    for (const outlet of outlets) {
      // Keep the mouth subtle; the heat field supplies the visible flame.
      c.fillStyle = 'rgba(25, 31, 33, 0.62)';
      c.beginPath();
      c.ellipse(
        outlet.x * this.camera.zoom,
        -outlet.y * this.camera.zoom,
        Math.max(1.3, this.camera.zoom * 0.065),
        Math.max(1.2, this.camera.zoom * 0.055),
        0,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.restore();
  }

  private styledCar(
    c: CanvasRenderingContext2D,
    body: Body,
    sim: Simulation,
    damage: VehicleDamage | null,
  ) {
    const { geometry, visual } = sim.car.preset;
    if (!visual) return;
    const center = this.camera.screen(body.position);
    const length = geometry.lengthM * this.camera.zoom,
      width = geometry.widthM * this.camera.zoom;
    const bodyWidth = width * 0.86;
    const rounded = visual.shape === 'suv' ? 9 : visual.shape === 'supercar' ? 24 : 19;
    c.save();
    c.translate(center.x, center.y);
    c.rotate(-body.angle);
    c.beginPath();
    this.vehicleBodyPath(c, length, bodyWidth, rounded, damage);
    c.fillStyle = visual.color;
    c.fill();
    c.strokeStyle = 'rgba(18, 29, 27, 0.72)';
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = 'rgba(16, 32, 36, 0.8)';
    const roofLength =
      length * (visual.shape === 'suv' ? 0.52 : visual.shape === 'supercar' ? 0.32 : 0.4);
    const roofWidth = bodyWidth * (visual.shape === 'suv' ? 0.72 : 0.64);
    const roofOffset = visual.shape === 'supercar' ? -length * 0.08 : -length * 0.015;
    c.beginPath();
    c.roundRect(
      roofOffset - roofLength / 2,
      -roofWidth / 2,
      roofLength,
      roofWidth,
      visual.shape === 'suv' ? 7 : 14,
    );
    c.fill();
    c.strokeStyle = 'rgba(235, 245, 241, 0.58)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(roofOffset + roofLength * 0.16, -roofWidth / 2 + 3);
    c.lineTo(roofOffset + roofLength * 0.16, roofWidth / 2 - 3);
    c.stroke();
    c.fillStyle = 'rgba(255, 246, 205, 0.9)';
    const mounts = vehicleLightMounts(sim.car.preset);
    for (const y of [-1, 1]) {
      c.beginPath();
      c.ellipse(
        mounts.headlights.xM * this.camera.zoom,
        y * mounts.headlights.yM * this.camera.zoom,
        4,
        3,
        0,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.fillStyle = 'rgba(139, 28, 21, 0.88)';
    for (const side of [-1, 1])
      c.fillRect(
        mounts.taillights.xM * this.camera.zoom - 2,
        side * mounts.taillights.yM * this.camera.zoom - 3,
        4,
        6,
      );
    c.restore();
  }

  ship(c: CanvasRenderingContext2D, body: Body, sim: Simulation) {
    const ship = sim.ship,
      craft = ship.craft,
      weight = body.world(ship.counterweight);
    this.line(
      c,
      body.world(plus(ship.counterweight, v(ship.radius))),
      body.world(plus(craft, v(-0.6))),
      '#ff6262',
      2,
    );
    const w = this.camera.screen(weight);
    c.beginPath();
    c.arc(w.x, w.y, ship.radius * this.camera.zoom, 0, Math.PI * 2);
    c.fillStyle = '#ff626215';
    c.fill();
    c.strokeStyle = '#ff6262';
    c.lineWidth = 2;
    c.stroke();
    const head = [v(1.2), v(-0.6, -0.8), v(-0.6, 0.8)].map((p) =>
      body.world(plus(craft, rotate(p, ship.headAngle))),
    );
    this.outline(c, head, '#ff6262');
    this.center(c, body, '#ff6262');
  }

  brick(c: CanvasRenderingContext2D, body: Body) {
    this.outline(
      c,
      [v(-2, -1), v(2, -1), v(2, 1), v(-2, 1)].map((p) => body.world(p)),
      '#f6bd79',
    );
    this.center(c, body, '#f6bd79');
  }

  private center(c: CanvasRenderingContext2D, body: Body, color: string) {
    const p = this.camera.screen(body.position);
    c.fillStyle = color;
    c.beginPath();
    c.arc(p.x, p.y, 3, 0, Math.PI * 2);
    c.fill();
    if (!this.camera.overlay && magnitude(body.velocity) > 0.1)
      this.line(c, body.position, plus(body.position, times(body.velocity, 0.35)), '#658da0');
  }
}
