import { vehicleCameraAnchor } from './scene/vehicle-camera';
import type { RenderCamera } from './scene/render-camera';
import { pageScroll } from './scene/page-scroll';

/** Owns the host canvas bitmap, CSS scale, and locked-camera output surface. */
export class RenderSurface {
  private sceneCanvas: HTMLCanvasElement | null = null;
  private sceneContext: CanvasRenderingContext2D;
  private documentOrigin = { x: 0, y: 0 };
  private readonly originalPosition: {
    position: string;
    left: string;
    top: string;
    translate: string;
  };

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly camera: RenderCamera,
    private readonly overlay: boolean,
    private readonly canvasWorld: boolean,
  ) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Joy Ride requires a 2D canvas context.');
    this.sceneContext = context;
    this.originalPosition = {
      position: canvas.style.position,
      left: canvas.style.left,
      top: canvas.style.top,
      translate: canvas.style.translate,
    };
  }

  setAbsoluteViewport() {
    if (!this.overlay) return;
    this.canvas.style.position = 'absolute';
    this.measureDocumentOrigin();
    this.place();
  }

  private measureDocumentOrigin() {
    if (!this.overlay) return;
    if (!this.canvas.offsetParent) {
      this.documentOrigin = { x: 0, y: 0 };
      return;
    }
    const parent = this.canvas.offsetParent;
    const bounds = parent.getBoundingClientRect();
    const scroll = pageScroll();
    this.documentOrigin = {
      x: bounds.left + scroll.x + parent.clientLeft,
      y: bounds.top + scroll.y + parent.clientTop,
    };
  }

  private place() {
    if (!this.overlay) return;
    const scroll = pageScroll();
    if (this.canvas.style.left !== '0px') this.canvas.style.left = '0px';
    if (this.canvas.style.top !== '0px') this.canvas.style.top = '0px';
    const translate = `${scroll.x - this.documentOrigin.x}px ${scroll.y - this.documentOrigin.y}px`;
    if (this.canvas.style.translate !== translate) this.canvas.style.translate = translate;
  }

  get context() {
    return this.sceneContext;
  }

  /** Resize the projection and its backing bitmaps; return the fluid pixel ratio. */
  resize(): number | undefined {
    const physicalWidth = Math.max(1, this.overlay ? window.innerWidth : this.canvas.clientWidth);
    const physicalHeight = Math.max(
      1,
      this.overlay ? window.innerHeight : this.canvas.clientHeight,
    );
    const viewportChanged =
      physicalWidth / this.camera.regionScale !== this.camera.width ||
      physicalHeight / this.camera.regionScale !== this.camera.height;
    this.camera.resizeLayout(physicalWidth, physicalHeight, window.devicePixelRatio || 1);
    const locked = this.canvasWorld && this.camera.cameraLock;
    if (locked) {
      this.sceneCanvas ??= document.createElement('canvas');
      this.sceneContext = this.sceneCanvas.getContext('2d')!;
    } else if (this.sceneCanvas) this.sceneContext = this.canvas.getContext('2d')!;
    if (this.overlay && (viewportChanged || this.canvas.style.width !== `${this.camera.width}px`)) {
      this.canvas.style.width = `${this.camera.width}px`;
      this.canvas.style.height = `${this.camera.height}px`;
      this.canvas.style.transformOrigin = '0 0';
      this.canvas.style.scale = String(this.camera.regionScale);
    }
    const bitmapWidth = Math.round(this.camera.width * this.camera.dpr);
    const bitmapHeight = Math.round(this.camera.height * this.camera.dpr);
    const target = locked ? this.sceneCanvas! : this.canvas;
    if (target.width !== bitmapWidth || target.height !== bitmapHeight) {
      target.width = bitmapWidth;
      target.height = bitmapHeight;
    }
    if (locked) {
      const outputRatio = this.camera.dpr / this.camera.regionScale;
      const outputWidth = Math.round(physicalWidth * outputRatio),
        outputHeight = Math.round(physicalHeight * outputRatio);
      if (this.canvas.width !== outputWidth) this.canvas.width = outputWidth;
      if (this.canvas.height !== outputHeight) this.canvas.height = outputHeight;
    }
    this.sceneContext.setTransform(this.camera.dpr, 0, 0, this.camera.dpr, 0, 0);
    this.measureDocumentOrigin();
    return this.canvasWorld ? this.camera.dpr : undefined;
  }

  clear() {
    this.place();
    this.sceneContext.setTransform(this.camera.dpr, 0, 0, this.camera.dpr, 0, 0);
    this.sceneContext.clearRect(0, 0, this.camera.width, this.camera.height);
  }

  presentLockedCamera() {
    if (!this.canvasWorld || !this.camera.cameraLock || !this.sceneCanvas) return;
    const context = this.canvas.getContext('2d')!;
    const ratio = this.camera.dpr / this.camera.regionScale;
    const anchor = vehicleCameraAnchor(
      this.camera.outputWidth,
      this.camera.outputHeight,
      this.camera.cameraFrame,
    );
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.save();
    context.translate(anchor.x * ratio, anchor.y * ratio);
    context.rotate(this.camera.cameraRotation);
    context.drawImage(this.sceneCanvas, -this.sceneCanvas.width / 2, -this.sceneCanvas.height / 2);
    context.restore();
  }

  dispose() {
    if (this.sceneCanvas) {
      this.sceneCanvas.width = 1;
      this.sceneCanvas.height = 1;
      this.sceneCanvas = null;
    }
    this.canvas.style.scale = '';
    this.canvas.style.transformOrigin = '';
    if (this.overlay) {
      this.canvas.style.position = this.originalPosition.position;
      this.canvas.style.left = this.originalPosition.left;
      this.canvas.style.top = this.originalPosition.top;
      this.canvas.style.translate = this.originalPosition.translate;
    }
  }
}
