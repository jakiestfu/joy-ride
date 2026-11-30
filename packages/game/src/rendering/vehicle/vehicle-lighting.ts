import type { Vec2 } from '../../vehicle/simulation';
import type { VehicleLightingOptions } from './vehicle-lighting-config';
import type { SmokeLight } from './vehicle-light-field';
import type { FluidWall } from '../fluid/fluid-config';
import { clipLight, lightShadow } from './light-occlusion';

export type VehicleLightInput = {
  center: Vec2;
  /** Screen rotation: the vehicle faces local positive X. */
  angle: number;
  width: number;
  height: number;
  /** Body-local screen pixels, shared by every light pass. */
  mounts: { headlights: readonly Vec2[]; taillights: readonly Vec2[] };
  dark: boolean;
  braking: number;
  options: VehicleLightingOptions;
  opacity?: number;
  image?: HTMLImageElement;
  source?: { x: number; y: number; width: number; height: number };
  /** Live solid obstacles in the same screen coordinates as center. */
  walls?: readonly FluidWall[];
};

type SpriteLighting = { silhouette: HTMLCanvasElement; brakes: HTMLCanvasElement | null };
const white = [0.82, 0.91, 1] as const;
const red = [1, 0.045, 0.018] as const;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function rgb(hex: string): [number, number, number] {
  const match = /^#([\da-f]{6})$/i.exec(hex);
  if (!match) return [0.4, 0.9, 1];
  const n = parseInt(match[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function point(input: VehicleLightInput, x: number, y: number): Vec2 {
  const cos = Math.cos(input.angle),
    sin = Math.sin(input.angle);
  return { x: input.center.x + cos * x - sin * y, y: input.center.y + sin * x + cos * y };
}

/** Small, cached source masks; no sprite readback or full-screen effect pass during driving. */
export class VehicleLighting {
  private sprites = new WeakMap<HTMLImageElement, Map<string, SpriteLighting | null>>();
  private halos = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();
  private beam: HTMLCanvasElement | null = null;

  private sprite(input: VehicleLightInput): SpriteLighting | null {
    const image = input.image;
    if (!image || !image.complete || !image.naturalWidth) return null;
    const source = input.source ?? {
      x: 0,
      y: 0,
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
    const tailKey = input.mounts.taillights
      .map(
        (mount) =>
          `${Math.round((mount.x / input.width) * 10000)},${Math.round((mount.y / input.height) * 10000)}`,
      )
      .join(';');
    const key = `${source.x},${source.y},${source.width},${source.height}|${tailKey}`;
    let crops = this.sprites.get(image);
    if (!crops) {
      crops = new Map();
      this.sprites.set(image, crops);
    }
    if (crops.has(key)) return crops.get(key) ?? null;
    const silhouette = document.createElement('canvas');
    silhouette.width = 192;
    silhouette.height = Math.max(24, Math.round((192 * source.height) / source.width));
    const context = silhouette.getContext('2d', { willReadFrequently: true });
    if (!context) {
      crops.set(key, null);
      return null;
    }
    context.drawImage(
      image,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      silhouette.width,
      silhouette.height,
    );
    let material: ImageData;
    try {
      material = context.getImageData(0, 0, silhouette.width, silhouette.height);
    } catch {
      // Cross-origin sprites may be drawable but unreadable. Fall back once,
      // rather than retrying an expensive tainted readback every frame.
      crops.set(key, null);
      return null;
    }
    const brakeData = context.createImageData(silhouette.width, silhouette.height);
    let redPixels = 0;
    for (let y = 0; y < silhouette.height; y++)
      for (let x = 0; x < silhouette.width; x++) {
        const index = (y * silhouette.width + x) * 4;
        const r = material.data[index];
        const g = material.data[index + 1];
        const b = material.data[index + 2];
        const a = material.data[index + 3];
        // Check color and rear position first; most sprite pixels need no lamp geometry work.
        if (x < silhouette.width * 0.27 && r > 100 && r > g * 1.6 && r > b * 1.5 && a > 100) {
          const nearLamp = input.mounts.taillights.some((mount) => {
            const dx = x - (0.5 + mount.x / input.width) * silhouette.width;
            const dy = y - (0.5 + mount.y / input.height) * silhouette.height;
            return dx * dx + dy * dy < (silhouette.height * 0.18) ** 2;
          });
          if (nearLamp) {
            brakeData.data[index] = 255;
            brakeData.data[index + 1] = 22;
            brakeData.data[index + 2] = 5;
            brakeData.data[index + 3] = Math.min(235, a);
            redPixels++;
          }
        }
        material.data[index] = 255;
        material.data[index + 1] = 255;
        material.data[index + 2] = 255;
        // Exclude the photographic ground shadow from the projected light footprint.
        material.data[index + 3] = a > 90 ? 255 : 0;
      }
    context.putImageData(material, 0, 0);
    let brakes: HTMLCanvasElement | null = null;
    if (redPixels > 1 && redPixels < silhouette.width * silhouette.height * 0.055) {
      brakes = document.createElement('canvas');
      brakes.width = silhouette.width;
      brakes.height = silhouette.height;
      brakes.getContext('2d')?.putImageData(brakeData, 0, 0);
    }
    const result = { silhouette, brakes };
    if (crops.size >= 8) crops.clear();
    crops.set(key, result);
    return result;
  }

  private halo(mask: HTMLCanvasElement, color: string): HTMLCanvasElement {
    let colors = this.halos.get(mask);
    if (!colors) {
      colors = new Map();
      this.halos.set(mask, colors);
    }
    const cached = colors.get(color);
    if (cached) return cached;
    const halo = document.createElement('canvas');
    halo.width = mask.width + 64;
    halo.height = mask.height + 64;
    const c = halo.getContext('2d')!;
    // Project the chassis footprint onto the ground; the car occludes the bright core above it.
    c.drawImage(mask, 32, 32);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, halo.width, halo.height);
    c.globalCompositeOperation = 'source-over';
    const tint = document.createElement('canvas');
    tint.width = halo.width;
    tint.height = halo.height;
    tint.getContext('2d')!.drawImage(halo, 0, 0);
    c.clearRect(0, 0, halo.width, halo.height);
    // Wide, soft ground spill plus a tighter saturated source, never a cut-out sprite outline.
    c.filter = 'blur(14px)';
    c.globalAlpha = 0.92;
    c.drawImage(tint, -2, -5, tint.width + 4, tint.height + 10);
    c.filter = 'blur(7px)';
    c.globalAlpha = 0.9;
    c.drawImage(tint, 0, 0);
    c.filter = 'blur(3px)';
    c.globalAlpha = 0.8;
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.lineCap = 'round';
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(32 + mask.width * 0.18, 32 + mask.height * (0.5 + side * 0.34));
      c.lineTo(32 + mask.width * 0.82, 32 + mask.height * (0.5 + side * 0.34));
      c.stroke();
    }
    c.filter = 'none';
    c.globalAlpha = 1;
    if (colors.size > 8) colors.clear();
    colors.set(color, halo);
    return halo;
  }

  private beamImage(): HTMLCanvasElement {
    if (this.beam) return this.beam;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const c = canvas.getContext('2d')!;
    const pixels = c.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++) {
        const along = x / canvas.width;
        const cross = (y / canvas.height - 0.5) * 2;
        const width = 0.035 + along * 0.94;
        const end = clamp((1 - along) / 0.4);
        const alpha = Math.exp((-cross * cross) / (width * width)) * end * end * (3 - 2 * end);
        const i = (y * canvas.width + x) * 4;
        pixels.data[i] = 210;
        pixels.data[i + 1] = 230;
        pixels.data[i + 2] = 255;
        pixels.data[i + 3] = Math.round(alpha * 255);
      }
    c.putImageData(pixels, 0, 0);
    this.beam = canvas;
    return canvas;
  }

  /** Enter screen coordinates only while calculating the lamp's wall clip. */
  private clip(c: CanvasRenderingContext2D, input: VehicleLightInput, mount: Vec2, range: number) {
    if (!input.walls?.length) return;
    c.rotate(-input.angle);
    c.translate(-input.center.x, -input.center.y);
    clipLight(c, point(input, mount.x, mount.y), range, input.walls);
    c.translate(input.center.x, input.center.y);
    c.rotate(input.angle);
  }

  /** Ground light sits beneath the actual vehicle and smoke. */
  ground(c: CanvasRenderingContext2D, input: VehicleLightInput) {
    const opacity = input.opacity ?? 1;
    const braking = input.options.brakeLights ? clamp(input.braking) : 0;
    if (opacity <= 0 || input.width <= 0) return;
    c.save();
    c.translate(input.center.x, input.center.y);
    c.rotate(input.angle);
    c.globalCompositeOperation = 'screen';
    if (input.dark && input.options.underglow && input.options.underglowOpacity > 0) {
      c.save();
      this.clip(c, input, { x: 0, y: 0 }, input.width * 1.5);
      const sprite = this.sprite(input);
      c.globalAlpha = clamp(input.options.underglowOpacity) * opacity;
      if (sprite) {
        const halo = this.halo(sprite.silhouette, input.options.underglow);
        const padX = (32 / sprite.silhouette.width) * input.width;
        const padY = (32 / sprite.silhouette.height) * input.height;
        c.drawImage(
          halo,
          -input.width / 2 - padX,
          -input.height / 2 - padY,
          input.width + padX * 2,
          input.height + padY * 2,
        );
      } else {
        c.shadowColor = input.options.underglow;
        c.shadowBlur = input.height * 0.5;
        c.fillStyle = input.options.underglow;
        c.beginPath();
        c.roundRect(
          -input.width * 0.43,
          -input.height * 0.38,
          input.width * 0.86,
          input.height * 0.76,
          input.height * 0.22,
        );
        c.fill();
        c.shadowBlur = 0;
      }
      c.restore();
    }
    if (input.dark && input.options.headlights)
      for (const mount of input.mounts.headlights) {
        c.save();
        this.clip(c, input, mount, input.width * 6.2);
        c.globalAlpha = 0.085 * opacity;
        c.drawImage(
          this.beamImage(),
          mount.x,
          mount.y - input.width * 0.68,
          input.width * 5.7,
          input.width * 1.36,
        );
        c.restore();
      }
    if ((input.dark && input.options.taillights) || braking > 0) {
      const brake = braking;
      for (const { x, y } of input.mounts.taillights) {
        const radius = input.height * (0.48 + brake * 0.38);
        c.save();
        this.clip(c, input, { x, y }, radius);
        c.globalAlpha = 0.1;
        const glow = c.createRadialGradient(x, y, 0, x, y, radius);
        const alpha = (input.dark ? 0.12 + brake * 0.19 : brake * 0.13) * opacity;
        glow.addColorStop(0, `rgba(255,30,8,${alpha})`);
        glow.addColorStop(1, 'rgba(255,20,4,0)');
        c.fillStyle = glow;
        c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
        c.restore();
      }
    }
    c.restore();
  }

  /** Tiny optical blooms outside the sprite; original red rear pixels brighten under braking. */
  glints(c: CanvasRenderingContext2D, input: VehicleLightInput) {
    c.save();
    c.translate(input.center.x, input.center.y);
    c.rotate(input.angle);
    c.globalCompositeOperation = 'screen';
    const opacity = input.opacity ?? 1;
    const braking = input.options.brakeLights ? clamp(input.braking) : 0;
    if (braking > 0) {
      const brakes = this.sprite(input)?.brakes;
      if (brakes) {
        c.globalAlpha = braking * opacity * (input.dark ? 0.9 : 0.52);
        c.shadowColor = '#ff250d';
        c.shadowBlur = input.height * (input.dark ? 0.16 : 0.055);
        c.drawImage(brakes, -input.width / 2, -input.height / 2, input.width, input.height);
      }
    }
    for (const front of [true, false]) {
      if (
        front
          ? !(input.dark && input.options.headlights)
          : !((input.dark && input.options.taillights) || braking > 0)
      )
        continue;
      for (const mount of input.mounts[front ? 'headlights' : 'taillights']) {
        c.save();
        c.globalAlpha =
          opacity * (front ? 0.75 : input.dark ? 0.34 + braking * 0.6 : braking * 0.45);
        // The sprite already contains the lens. Add only a soft optical bloom at that lens.
        const radius = input.height * (front ? 0.15 : 0.12);
        this.clip(c, input, mount, radius);
        const bloom = c.createRadialGradient(mount.x, mount.y, 0, mount.x, mount.y, radius);
        bloom.addColorStop(0, front ? '#e6f1ffd9' : '#ff3518c0');
        bloom.addColorStop(0.28, front ? '#c1dcff70' : '#ff230760');
        bloom.addColorStop(1, front ? '#c1dcff00' : '#ff230700');
        c.fillStyle = bloom;
        c.beginPath();
        c.arc(mount.x, mount.y, radius, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }
    c.restore();
  }

  smokeLights(input: VehicleLightInput): SmokeLight[] {
    const lights: SmokeLight[] = [];
    const forward = { x: Math.cos(input.angle), y: Math.sin(input.angle) };
    const opacity = input.opacity ?? 1;
    const braking = input.options.brakeLights ? clamp(input.braking) : 0;
    if (input.dark && input.options.headlights)
      for (const mount of input.mounts.headlights)
        lights.push({
          point: point(input, mount.x, mount.y),
          direction: forward,
          color: white,
          range: input.width * 6.2,
          radius: input.height * 0.075,
          spread: 0.14,
          intensity: 1.7 * opacity,
        });
    if ((input.dark && input.options.taillights) || braking > 0)
      for (const mount of input.mounts.taillights)
        lights.push({
          point: point(input, mount.x, mount.y),
          direction: { x: -forward.x, y: -forward.y },
          color: red,
          range: input.width * (braking > 0 ? 1.6 : 0.9),
          radius: input.height * 0.15,
          spread: 0.46,
          intensity: opacity * (input.dark ? 0.24 + braking * 0.85 : braking * 0.42),
        });
    if (input.dark && input.options.underglow && input.options.underglowOpacity > 0)
      for (const along of [-0.27, 0, 0.27])
        lights.push({
          point: point(input, input.width * along, 0),
          direction: { x: 0, y: 0 },
          color: rgb(input.options.underglow),
          range: input.height,
          radius: input.height * 0.8,
          spread: 0,
          intensity: opacity * input.options.underglowOpacity * 0.8,
        });
    return lights.map((light) => {
      const shadow = lightShadow(
        light.point,
        Math.max(light.range, light.radius * 4),
        input.walls ?? [],
      );
      return shadow ? { ...light, shadow } : light;
    });
  }
}
