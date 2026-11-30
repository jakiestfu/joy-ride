import { burnOpacity } from './burn-opacity';
import { recordDriveCount } from '../../rendering/performance';

type Sprite = {
  canvas: HTMLCanvasElement;
  revision: number;
  tint: number;
  radialStep: number;
  phase: number;
};

export type RadialBurn = {
  originX: number;
  originY: number;
  farthest: number;
  age: number;
  spreadSeconds: number;
  burnSeconds: number;
};

const smoothstep = (start: number, end: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
};

/** Recolors a glyph's existing alpha mask only when its visible 8-bit color changes. */
export class BurnSpriteCache {
  private sprites = new WeakMap<HTMLCanvasElement, Sprite>();
  private colors = new Map<string, readonly [number, number, number]>();
  private colorCanvas: HTMLCanvasElement | null = null;
  private nextPhase = 0;

  get(
    source: HTMLCanvasElement,
    brightness: number,
    color: string,
    revision: number,
    dirty = false,
  ) {
    if (brightness >= 1) return source;
    const [red, green, blue] = this.rgb(color);
    let sprite = this.sprites.get(source);
    if (!sprite || sprite.canvas.width !== source.width || sprite.canvas.height !== source.height) {
      const canvas = document.createElement('canvas');
      canvas.width = source.width;
      canvas.height = source.height;
      sprite = { canvas, revision: -1, tint: -1, radialStep: -1, phase: this.nextPhase };
      this.nextPhase = (this.nextPhase + 0.61803398875) % 1;
      this.sprites.set(source, sprite);
    }
    const level = Math.max(0, Math.min(1, Math.round(brightness * 32 + sprite.phase - 0.5) / 32));
    const r = Math.round(red * level);
    const g = Math.round(green * level);
    const b = Math.round(blue * level);
    const tint = (r << 16) | (g << 8) | b;
    if (dirty || sprite.revision !== revision || sprite.tint !== tint) {
      recordDriveCount('burn sprite recolors');
      const context = sprite.canvas.getContext('2d');
      if (context) {
        context.clearRect(0, 0, source.width, source.height);
        context.globalCompositeOperation = 'source-over';
        context.drawImage(source, 0, 0);
        context.globalCompositeOperation = 'source-in';
        context.fillStyle = `rgb(${r} ${g} ${b})`;
        context.fillRect(0, 0, source.width, source.height);
        context.globalCompositeOperation = 'source-over';
        sprite.revision = revision;
        sprite.tint = tint;
        sprite.radialStep = -1;
      }
    }
    return sprite.canvas;
  }

  /** SVG ink fades along the same radial fire front used by the WebGL burn mask. */
  getRadialBurn(source: HTMLCanvasElement, burn: RadialBurn, revision: number) {
    let sprite = this.sprites.get(source);
    if (!sprite || sprite.canvas.width !== source.width || sprite.canvas.height !== source.height) {
      const canvas = document.createElement('canvas');
      canvas.width = source.width;
      canvas.height = source.height;
      sprite = { canvas, revision: -1, tint: -1, radialStep: -1, phase: 0 };
      this.sprites.set(source, sprite);
    }
    const step = Math.round(burn.age * 30);
    if (sprite.revision === revision && sprite.radialStep === step) return sprite.canvas;
    const context = sprite.canvas.getContext('2d');
    if (!context) return source;
    context.save();
    context.clearRect(0, 0, source.width, source.height);
    context.drawImage(source, 0, 0);
    const gradient = (opacity: (progress: number) => number) => {
      const paint = context.createRadialGradient(
        burn.originX,
        burn.originY,
        0,
        burn.originX,
        burn.originY,
        Math.max(1, burn.farthest),
      );
      for (let index = 0; index <= 16; index++) {
        const fraction = index / 16;
        const progress =
          (burn.age - fraction * burn.spreadSeconds) / Math.max(0.01, burn.burnSeconds);
        paint.addColorStop(fraction, `rgba(0, 0, 0, ${opacity(progress)})`);
      }
      return paint;
    };
    context.globalCompositeOperation = 'source-atop';
    context.fillStyle = gradient((progress) => smoothstep(0.12, 0.72, progress) * 0.95);
    context.fillRect(0, 0, source.width, source.height);
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = gradient((progress) => 1 - burnOpacity(progress, 0.78, 1.02));
    context.fillRect(0, 0, source.width, source.height);
    context.restore();
    sprite.revision = revision;
    sprite.radialStep = step;
    sprite.tint = -1;
    return sprite.canvas;
  }

  bytesFor(source?: HTMLCanvasElement) {
    const canvas = source && this.sprites.get(source)?.canvas;
    return canvas ? canvas.width * canvas.height * 4 : 0;
  }

  clear() {
    this.sprites = new WeakMap();
    this.colors.clear();
    this.colorCanvas = null;
    this.nextPhase = 0;
  }

  /** Parsed 8-bit RGB for a CSS color, cached per string. */
  rgb(value: string): readonly [number, number, number] {
    const cached = this.colors.get(value);
    if (cached) return cached;
    const canvas = (this.colorCanvas ??= document.createElement('canvas'));
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return [255, 255, 255];
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const pixel = context.getImageData(0, 0, 1, 1).data;
    const color = [pixel[0], pixel[1], pixel[2]] as const;
    this.colors.set(value, color);
    return color;
  }
}
