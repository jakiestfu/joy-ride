import { invalidatePageScroll, pageScroll } from './page-scroll';
import {
  dampCameraAngle,
  vehicleCameraExtent,
  vehicleCameraCenter,
  vehicleCameraAnchor,
  vehicleCameraPoint,
  vehicleCameraInverse,
} from './vehicle-camera';
import { worldPixelsPerMeter, worldToScene, sceneToWorld } from '../../game/scene-geometry';
import {
  clamp,
  magnitude,
  minus,
  plus,
  times,
  v,
  type Vec2,
  type Simulation,
} from '../../vehicle/simulation';
import { viewportScrollDelta } from './viewport';
import { CameraRegions, cameraRegionScale, type CameraRegion } from './camera-regions';
import { PageScene, type DocumentProjection } from './page-scene';
import { cloneState } from '../../state/clone-state';

type RenderCameraCheckpoint = {
  outputWidth: number;
  outputHeight: number;
  cameraRotation: number;
  cameraLock: boolean;
  cameraSmoothing: number;
  cameraLockInitialized: boolean;
  width: number;
  height: number;
  dpr: number;
  smokeMargin: number;
  regionScale: number;
  canvasWorldScale: number;
  cameraFrame: { x: number; y: number; width: number; height: number } | null;
  camera: Vec2;
  zoom: number;
  baseZoom: number;
  slowMoScale: number;
  zoomAnchor: Vec2;
  pageSize: { width: number; height: number };
  lastFrame: number;
  originScroll: Vec2;
  observedScroll: Vec2;
  virtualScroll: Vec2;
  followInterrupted: boolean;
  deadZone: boolean;
};

/** Owns projection, camera motion and the host page's presentation transforms. */
export class RenderCamera {
  constructor(
    readonly overlay: boolean,
    readonly canvasWorld: boolean,
    private readonly requestResize: () => void,
  ) {
    if (overlay) {
      this.originScroll = v(window.scrollX, window.scrollY);
      this.observedScroll = { ...this.originScroll };
      this.pageSize = {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      };
    }
  }
  private resize() {
    this.requestResize();
  }
  get pixelSpace() {
    return this.overlay || this.canvasWorld;
  }
  get timeSeconds() {
    return this.lastFrame / 1000;
  }
  rebaseTime(time: number) {
    this.lastFrame = time;
  }
  captureState(): RenderCameraCheckpoint {
    return cloneState({
      outputWidth: this.outputWidth,
      outputHeight: this.outputHeight,
      cameraRotation: this.cameraRotation,
      cameraLock: this.cameraLock,
      cameraSmoothing: this.cameraSmoothing,
      cameraLockInitialized: this.cameraLockInitialized,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      smokeMargin: this.smokeMargin,
      regionScale: this.regionScale,
      canvasWorldScale: this.canvasWorldScale,
      cameraFrame: this.cameraFrame,
      camera: this.camera,
      zoom: this.zoom,
      baseZoom: this.baseZoom,
      slowMoScale: this.slowMoScale,
      zoomAnchor: this.zoomAnchor,
      pageSize: this.pageSize,
      lastFrame: this.lastFrame,
      originScroll: this.originScroll,
      observedScroll: this.observedScroll,
      virtualScroll: this.virtualScroll,
      followInterrupted: this.followInterrupted,
      deadZone: this.deadZone,
    });
  }
  restoreState(data: RenderCameraCheckpoint) {
    const state = cloneState(data);
    this.vehicleReveal = null;
    this.outputWidth = state.outputWidth;
    this.outputHeight = state.outputHeight;
    this.cameraRotation = state.cameraRotation;
    this.cameraLock = state.cameraLock;
    this.cameraSmoothing = state.cameraSmoothing;
    this.cameraLockInitialized = state.cameraLockInitialized;
    this.width = state.width;
    this.height = state.height;
    this.dpr = state.dpr;
    this.smokeMargin = state.smokeMargin;
    this.regionScale = state.regionScale;
    this.canvasWorldScale = state.canvasWorldScale;
    this.cameraFrame = state.cameraFrame;
    this.camera = state.camera;
    this.zoom = state.zoom;
    this.baseZoom = state.baseZoom;
    this.slowMoScale = state.slowMoScale;
    this.zoomAnchor = state.zoomAnchor;
    this.pageSize = state.pageSize;
    this.lastFrame = state.lastFrame;
    this.originScroll = state.originScroll;
    this.observedScroll = state.observedScroll;
    this.virtualScroll = state.virtualScroll;
    this.followInterrupted = state.followInterrupted;
    this.deadZone = state.deadZone;
  }
  restorePresentation() {
    this.setVirtualScroll({ ...this.virtualScroll });
    if (!this.overlay) return;
    window.scrollTo(this.observedScroll.x, this.observedScroll.y);
    invalidatePageScroll();
    this.resize();
    this.cameraRegions.reset();
    this.presentPage();
  }
  reset() {
    this.vehicleReveal = null;
    this.camera = v();
    this.cameraLockInitialized = false;
    this.slowMoZoom = 1;
    this.zoomAnchor = v();
    this.pageScene.clear();
    this.setVirtualScroll(v());
    if (this.overlay)
      this.pageSize = {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      };
    this.activeCameraRegion = null;
    this.cameraRegions.reset();
    this.regionScale = this.canvasWorld ? this.canvasWorldScale : 1;
    this.resize();
  }
  private vehicleReveal: {
    sim: Simulation;
    start: Vec2;
    started: number | null;
    duration: number;
  } | null = null;

  /** Frame-driven easing also supports the virtual camera beyond native scroll limits. */
  revealVehicle(sim: Simulation, duration = 550) {
    if (!this.overlay) return;
    this.syncScroll();
    this.followInterrupted = true;
    this.vehicleReveal = { sim, start: this.sceneScroll(), started: null, duration };
  }
  private advanceVehicleReveal(time: number, focus: Simulation) {
    const reveal = this.vehicleReveal;
    if (!reveal) return;
    reveal.started ??= time;
    const progress =
      reveal.duration <= 0 ? 1 : clamp((time - reveal.started) / reveal.duration, 0, 1);
    const ease = progress * progress * (3 - 2 * progress);
    const target = minus(
      this.documentPoint(reveal.sim.body.position),
      v(this.width / 2, this.height / 2),
    );
    // Stay within the document when the vehicle is on the page; retain boundless-world travel.
    if (
      !this.virtualScroll.x &&
      target.x >= -this.width / 2 &&
      target.x <= this.pageSize.width - this.width / 2
    )
      target.x = clamp(target.x, 0, Math.max(0, this.pageSize.width - this.width));
    if (
      !this.virtualScroll.y &&
      target.y >= -this.height / 2 &&
      target.y <= this.pageSize.height - this.height / 2
    )
      target.y = clamp(target.y, 0, Math.max(0, this.pageSize.height - this.height));
    this.moveSceneTo(plus(reveal.start, times(minus(target, reveal.start), ease)));
    if (progress === 1) {
      this.vehicleReveal = null;
      if (reveal.sim === focus) this.followInterrupted = false;
    }
  }
  resetFollow() {
    this.vehicleReveal = null;
    if (!this.overlay) return;
    this.originScroll = v(window.scrollX, window.scrollY);
    this.observedScroll = { ...this.originScroll };
    this.followInterrupted = false;
  }
  dispose() {
    this.vehicleReveal = null;
    this.pageScene.clear();
    this.setVirtualScroll(v());
    invalidatePageScroll();
  }
  /** Resize projection only; the surface and effect owners allocate their resources. */
  resizeLayout(physicalWidth: number, physicalHeight: number, devicePixelRatio: number) {
    this.outputWidth = physicalWidth;
    this.outputHeight = physicalHeight;
    const locked = this.canvasWorld && this.cameraLock;
    const extent = locked
      ? vehicleCameraExtent(physicalWidth, physicalHeight, this.cameraFrame)
      : 0;
    const width = (locked ? extent : physicalWidth) / this.regionScale;
    const height = (locked ? extent : physicalHeight) / this.regionScale;
    if (this.overlay && this.width > 1 && (width !== this.width || height !== this.height)) {
      this.originScroll.x += (this.width - width) / 2;
      this.originScroll.y += (this.height - height) / 2;
    }
    this.width = width;
    this.height = height;
    const short = Math.min(physicalWidth, physicalHeight);
    this.baseZoom = this.canvasWorld
      ? worldPixelsPerMeter
      : this.overlay
        ? Math.max(14, Math.min(28, short / 11))
        : Math.max(1, Math.min(short < 600 ? 32 : 28, (short - 32) / 10, short / 25));
    this.zoom = this.baseZoom * (this.canvasWorld || this.overlay ? 1 : this.slowMoZoom);
    if (this.overlay && this.regionScale === 1 && !this.virtualScroll.x && !this.virtualScroll.y)
      this.pageSize = {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      };
    this.smokeMargin = this.canvasWorld
      ? 96 / this.regionScale
      : this.pixelSpace
        ? Math.min(112, Math.max(72, Math.min(this.width, this.height) * 0.1))
        : 0;
    const canvasPixels = this.width * this.height;
    this.dpr = Math.min(
      // Density is in scene space; zoom must not reduce the output pixel density.
      2 * (this.canvasWorld ? this.regionScale : 1),
      devicePixelRatio * this.regionScale,
      Math.sqrt(24_000_000 / canvasPixels),
      16_384 / Math.max(this.width, this.height),
    );
  }

  outputWidth = 1;

  outputHeight = 1;

  cameraRotation = 0;

  /** Canvas worlds only: keep the vehicle pointing up, rotating the complete scene. */
  cameraLock = false;

  cameraSmoothing = 0.25;

  private cameraLockInitialized = false;

  width = 1;

  height = 1;

  dpr = 1;

  smokeMargin = 0;

  private pageScene = new PageScene();

  private cameraRegions = new CameraRegions(this.pageScene);

  get documentProjection(): DocumentProjection {
    return this.pageScene;
  }

  private activeCameraRegion: CameraRegion | null = null;

  regionScale = 1;

  private canvasWorldScale = 1;

  cameraFrame: { x: number; y: number; width: number; height: number } | null = null;

  camera = v();

  zoom = 28;

  private baseZoom = 28;

  private slowMoScale = 1;
  get slowMoZoom() {
    return this.slowMoScale ?? 1;
  }
  set slowMoZoom(value: number) {
    this.slowMoScale = value;
  }

  private zoomAnchor = v();

  private pageSize = { width: 1, height: 1 };

  private lastFrame = 0;

  private originScroll = v();

  private observedScroll = v();

  private virtualScroll = v();

  private followInterrupted = false;

  deadZone = true;

  screen(point: Vec2): Vec2 {
    return v(
      this.width / 2 + (point.x - this.camera.x) * this.zoom,
      this.height / 2 - (point.y - this.camera.y) * this.zoom,
    );
  }

  world(point: Vec2): Vec2 {
    return v(
      this.camera.x + (point.x - this.width / 2) / this.zoom,
      this.camera.y - (point.y - this.height / 2) / this.zoom,
    );
  }

  vehicleViewportPosition(point: Vec2): Vec2 {
    if (this.overlay) this.syncScroll();
    return this.screen(point);
  }

  /** Document coordinates with the extra canvas travel beyond scroll limits. */
  sceneScroll(): Vec2 {
    if (this.canvasWorld)
      return v(
        this.camera.x * worldPixelsPerMeter - this.width / 2,
        -this.camera.y * worldPixelsPerMeter - this.height / 2,
      );
    return plus(pageScroll(), this.virtualScroll);
  }

  virtualOffset(): Vec2 {
    return { ...this.virtualScroll };
  }

  /** World position as a document pixel, for collisions with page content. */
  documentPoint(point: Vec2): Vec2 {
    if (this.canvasWorld) return worldToScene(point);
    if (this.overlay) this.syncScroll();
    return plus(this.screen(point), this.sceneScroll());
  }

  /** Inverse mapping for route targets measured in document pixels. */
  worldFromDocument(point: Vec2): Vec2 {
    if (this.canvasWorld) return sceneToWorld(point);
    if (this.overlay) this.syncScroll();
    return this.world(minus(point, this.sceneScroll()));
  }

  /** Pixels per simulation metre at the current zoom. */
  documentScale(): number {
    return this.canvasWorld ? worldPixelsPerMeter : this.zoom;
  }

  /** Coordinates used by effects and liquid fields in this camera mode. */
  particlePoint(worldPoint: Vec2): Vec2 {
    return this.pixelSpace ? this.documentPoint(worldPoint) : { ...worldPoint };
  }

  particleScale(): number {
    return this.pixelSpace ? this.documentScale() : 1;
  }

  viewportSize() {
    return { width: this.width, height: this.height };
  }

  presentationScale() {
    return this.regionScale;
  }

  /** Presentation-only zoom for metre-based canvas worlds. Collision/mark coordinates stay fixed.
   * Framed previews may opt into a higher cap (up to 4); driving keeps its 1.5 default. */
  setCanvasWorldScale(scale: number, maximumScale = 1.5) {
    if (!this.canvasWorld) return;
    this.canvasWorldScale = Math.max(
      0.2,
      Math.min(
        Math.max(0.2, Math.min(4, Number.isFinite(maximumScale) ? maximumScale : 1.5)),
        Number.isFinite(scale) ? scale : 1,
      ),
    );
    const presentationScale = this.canvasWorldScale * this.slowMoZoom;
    if (this.regionScale === presentationScale) return;
    this.regionScale = presentationScale;
    this.resize();
  }

  /** Screen-space area available to a framed region, excluding host-owned controls. */
  setCameraFrame(frame: { x: number; y: number; width: number; height: number } | null) {
    this.cameraFrame = frame;
    if (this.canvasWorld && this.cameraLock) this.resize();
  }

  setCameraLock(enabled: boolean) {
    if (!this.canvasWorld || this.cameraLock === enabled) return;
    this.cameraLock = enabled;
    this.cameraLockInitialized = false;
    if (!enabled) this.cameraRotation = 0;
    this.resize();
  }

  viewportFromDocument(point: Vec2): Vec2 {
    const screen = times(minus(point, this.sceneScroll()), this.regionScale);
    return this.canvasWorld && this.cameraLock
      ? vehicleCameraPoint(
          screen,
          vehicleCameraCenter(this.width, this.height, this.regionScale),
          vehicleCameraAnchor(this.outputWidth, this.outputHeight, this.cameraFrame),
          this.cameraRotation,
        )
      : screen;
  }

  documentFromViewport(point: Vec2): Vec2 {
    const screen =
      this.canvasWorld && this.cameraLock
        ? vehicleCameraInverse(
            point,
            vehicleCameraCenter(this.width, this.height, this.regionScale),
            vehicleCameraAnchor(this.outputWidth, this.outputHeight, this.cameraFrame),
            this.cameraRotation,
          )
        : point;
    return plus(times(screen, 1 / this.regionScale), this.sceneScroll());
  }

  bounds() {
    if (this.overlay) this.syncScroll();
    const x = this.width / (2 * this.zoom) - 3 / this.zoom;
    const y = this.height / (2 * this.zoom) - 3 / this.zoom;
    return {
      left: this.camera.x - x,
      right: this.camera.x + x,
      bottom: this.camera.y - y,
      top: this.camera.y + y,
    };
  }

  private presentPage() {
    if (!this.overlay) return;
    if (
      this.virtualScroll.x ||
      this.virtualScroll.y ||
      this.activeCameraRegion ||
      this.regionScale !== 1
    ) {
      this.pageScene.apply(this.regionScale, this.sceneScroll(), {
        width: this.width,
        height: this.height,
        pageWidth: this.pageSize.width,
        pageHeight: this.pageSize.height,
      });
    } else this.pageScene.clear();
  }

  private scrollPageTo(target: Vec2) {
    const current = pageScroll();
    const left =
      clamp(target.x, 0, Math.max(0, this.pageSize.width - this.outputWidth)) - current.x;
    const top =
      clamp(target.y, 0, Math.max(0, this.pageSize.height - this.outputHeight)) - current.y;
    if (!left && !top) return;
    window.scrollBy({ left, top, behavior: 'instant' });
    invalidatePageScroll();
  }

  private setVirtualScroll(offset: Vec2) {
    if (!this.overlay) return;
    this.virtualScroll = v(
      Math.abs(offset.x) < 0.01 ? 0 : offset.x,
      Math.abs(offset.y) < 0.01 ? 0 : offset.y,
    );
    const body = document.body;
    if (this.virtualScroll.x || this.virtualScroll.y) {
      if (body.dataset.jrVirtualCamera === undefined) body.dataset.jrVirtualCamera = '';
    } else {
      if (body.dataset.jrVirtualCamera !== undefined) delete body.dataset.jrVirtualCamera;
    }
  }

  private syncScroll(fromCar = false) {
    const current = v(pageScroll().x, pageScroll().y);
    if (!fromCar) {
      const manualDelta = minus(current, this.observedScroll);
      if (magnitude(manualDelta) > 0.5 && (this.virtualScroll.x || this.virtualScroll.y)) {
        // A presentation transform can temporarily reduce native overflow. The browser
        // clamps an old scroll position; preserve the scene position instead of treating
        // that forced clamp as user scrolling. Wheel/touch intent still interrupts follow.
        const maxX = Math.max(0, document.documentElement.scrollWidth - this.outputWidth);
        const maxY = Math.max(0, document.documentElement.scrollHeight - this.outputHeight);
        const clamped = v(
          this.observedScroll.x > maxX && Math.abs(current.x - maxX) < 1 ? manualDelta.x : 0,
          this.observedScroll.y > maxY && Math.abs(current.y - maxY) < 1 ? manualDelta.y : 0,
        );
        this.setVirtualScroll(minus(this.virtualScroll, clamped));
        manualDelta.x -= clamped.x;
        manualDelta.y -= clamped.y;
      }
      if (magnitude(manualDelta) > 0.5) this.followInterrupted = true;
    }
    this.observedScroll = current;
    this.presentPage();
    // The spawn scroll position remains fixed. Extra camera travel shifts
    // the page scene when the browser reaches its scroll limit.
    const scene = plus(current, this.virtualScroll);
    this.camera = v(
      (scene.x - this.originScroll.x - this.zoomAnchor.x * (this.baseZoom - this.zoom)) / this.zoom,
      -(scene.y - this.originScroll.y + this.zoomAnchor.y * (this.baseZoom - this.zoom)) /
        this.zoom,
    );
  }

  resumeFollow() {
    this.vehicleReveal = null;
    if (!this.overlay) return;
    this.syncScroll();
    this.followInterrupted = false;
  }

  interruptFollow() {
    this.vehicleReveal = null;
    if (this.overlay) this.followInterrupted = true;
  }

  /** Put the host page back when driving ends, keeping the parked car on screen. */
  restorePage(sim: Simulation) {
    if (
      !this.overlay ||
      (!this.virtualScroll.x &&
        !this.virtualScroll.y &&
        !this.activeCameraRegion &&
        this.regionScale === 1)
    )
      return false;
    this.syncScroll(true);
    const point = times(this.screen(sim.body.position), this.regionScale ?? 1);
    if (this.activeCameraRegion || this.regionScale !== 1) {
      this.slowMoZoom = 1;
      this.pageScene.clear();
      this.activeCameraRegion = null;
      this.regionScale = 1;
      this.resize();
    }
    this.setVirtualScroll(v());
    this.syncScroll(true);
    sim.body.position = this.world(point);
    return true;
  }

  /** Follow the vehicle, including while coasting, until the user scrolls away. */
  followDocument(sim: Simulation): boolean {
    if (!this.overlay) return false;
    if (this.vehicleReveal || this.activeCameraRegion?.fixed) return true;
    this.zoomAnchor = { ...sim.body.position };
    this.syncScroll();
    if (this.followInterrupted) return false;
    const center = this.screen(sim.body.position);
    const margin = Math.max(
      (sim.car.preset.geometry.lengthM * this.zoom) / 2 + 12,
      Math.min(this.width, this.height) * 0.25,
    );
    const delta = viewportScrollDelta(center, { width: this.width, height: this.height }, margin);
    if (delta.x || delta.y) {
      if (sim.barrier) {
        window.scrollBy({ left: delta.x, top: delta.y, behavior: 'instant' });
        invalidatePageScroll();
      } else {
        // Spend an existing virtual offset first when driving back toward the page.
        const reclaim = v(
          delta.x * this.virtualScroll.x < 0
            ? Math.sign(delta.x) * Math.min(Math.abs(delta.x), Math.abs(this.virtualScroll.x))
            : 0,
          delta.y * this.virtualScroll.y < 0
            ? Math.sign(delta.y) * Math.min(Math.abs(delta.y), Math.abs(this.virtualScroll.y))
            : 0,
        );
        this.setVirtualScroll(plus(this.virtualScroll, reclaim));
        const remaining = minus(delta, reclaim);
        const before = pageScroll();
        if (remaining.x || remaining.y) {
          this.scrollPageTo(plus(before, remaining));
        }
        const actual = minus(pageScroll(), before);
        this.setVirtualScroll(plus(this.virtualScroll, minus(remaining, actual)));
      }
    }
    this.syncScroll(true);
    return true;
  }

  private moveSceneTo(target: Vec2) {
    this.scrollPageTo(target);
    this.setVirtualScroll(v(target.x - pageScroll().x, target.y - pageScroll().y));
    this.syncScroll(true);
  }

  private updateCameraRegion(region: CameraRegion | null, point: Vec2) {
    const frame = this.cameraFrame ?? {
      x: 0,
      y: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const leaving = this.activeCameraRegion !== null && !region;
    const entering = region !== null && this.activeCameraRegion?.element !== region.element;
    const baseScale = region
      ? region.fixed
        ? cameraRegionScale(region.bounds, frame, region.zoom)
        : Math.max(0.1, Math.min(3, region.zoom ?? 1))
      : 1;
    const scale = baseScale * this.slowMoZoom;
    const oldScale = this.regionScale;
    const anchor = times(minus(point, this.sceneScroll()), oldScale);
    this.activeCameraRegion = region;

    if (Math.abs(scale - this.regionScale) > 0.0001) {
      this.regionScale = scale;
      this.resize();
    }
    if (region?.fixed) {
      this.zoom = this.baseZoom;
      const b = region.bounds;
      this.moveSceneTo(
        v(
          b.x + b.width / 2 - (frame.x + frame.width / 2) / this.regionScale,
          b.y + b.height / 2 - (frame.y + frame.height / 2) / this.regionScale,
        ),
      );
    } else if (leaving || entering) {
      this.followInterrupted = false;
      this.moveSceneTo(v(point.x - this.width / 2, point.y - this.height / 2));
    }
    if (!region?.fixed && !leaving && !entering && Math.abs(scale - oldScale) > 0.0001)
      this.moveSceneTo(minus(point, times(anchor, 1 / scale)));
    this.presentPage();
  }

  cameraStep(sim: Simulation, time: number) {
    const dt = this.lastFrame ? clamp((time - this.lastFrame) / 1000, 0, 0.1) : 1 / 60;
    this.lastFrame = time;
    const body = sim.body;
    if (this.canvasWorld) {
      if (this.cameraLock) {
        const target = body.angle - Math.PI / 2;
        const snap =
          !this.cameraLockInitialized || magnitude(minus(body.position, this.camera)) > 40;
        this.cameraRotation = snap
          ? target
          : dampCameraAngle(this.cameraRotation, target, dt, this.cameraSmoothing);
        if (snap) this.camera = { ...body.position };
        this.cameraLockInitialized = true;
      } else this.cameraRotation = 0;
    }
    const pagePoint = v(
      this.width / 2 + body.position.x * this.baseZoom + this.originScroll.x,
      this.height / 2 - body.position.y * this.baseZoom + this.originScroll.y,
    );
    const region = this.overlay ? this.cameraRegions.at(pagePoint, this.virtualScroll, time) : null;
    if (this.overlay) this.updateCameraRegion(region, pagePoint);
    const oldZoom = this.zoom;
    if (this.canvasWorld) {
      const scale = this.canvasWorldScale * this.slowMoZoom;
      if (Math.abs(this.regionScale - scale) > 0.0001) {
        this.regionScale = scale;
        this.resize();
      }
      this.zoom = this.baseZoom;
    } else this.zoom = this.baseZoom * (this.overlay ? 1 : this.slowMoZoom);
    if (this.overlay) {
      this.zoomAnchor = { ...body.position };
      this.syncScroll();
      this.advanceVehicleReveal(time, sim);
      return;
    }
    if (sim.barrier) return;
    const ratio = oldZoom / this.zoom;
    this.camera = v(
      body.position.x - (body.position.x - this.camera.x) * ratio,
      body.position.y - (body.position.y - this.camera.y) * ratio,
    );
    if (this.canvasWorld && this.cameraLock) {
      const amount = this.cameraSmoothing <= 0 ? 1 : 1 - Math.exp(-dt / this.cameraSmoothing);
      this.camera = plus(this.camera, times(minus(body.position, this.camera), amount));
      return;
    }
    if (!this.deadZone) {
      const frame = this.canvasWorld && !this.cameraLock ? this.cameraFrame : null;
      this.camera = frame
        ? v(
            body.position.x -
              ((frame.x + frame.width / 2) / this.regionScale - this.width / 2) / this.zoom,
            body.position.y +
              ((frame.y + frame.height / 2) / this.regionScale - this.height / 2) / this.zoom,
          )
        : { ...body.position };
      return;
    }
    const marginX = (this.width * 0.18) / this.zoom,
      marginY = (this.height * 0.18) / this.zoom;
    const target = v(
      body.position.x - clamp(body.position.x - this.camera.x, -marginX, marginX),
      body.position.y - clamp(body.position.y - this.camera.y, -marginY, marginY),
    );
    this.camera = plus(this.camera, times(minus(target, this.camera), 1 - Math.exp(-16 * dt)));
  }
}
