import type { Vec2 } from '../../vehicle/simulation';
import { worldPixelsPerMeter as ppm } from '../../game/scene-geometry';

import { vehicleImageFootprint } from '../../vehicle/image-footprint';
import type { VehiclePreset } from '../../vehicle/presets';

/** Tint the same cropped or deformed image alpha that the renderer paints for the car. */
export function createVehicleShadow(
  image: HTMLImageElement,
  preset: VehiclePreset,
  deformed: HTMLCanvasElement | null,
  pixelsPerMeter: number,
  pixelRatio: number,
) {
  const footprint = vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight);
  const factor = Math.min(1, 512 / Math.max(footprint.source.width, footprint.source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(footprint.source.width * factor));
  canvas.height = Math.max(1, Math.round(footprint.source.height * factor));
  const context = canvas.getContext('2d');
  if (!context) return null;
  if (deformed) context.drawImage(deformed, 0, 0, canvas.width, canvas.height);
  else
    context.drawImage(
      image,
      footprint.source.x,
      footprint.source.y,
      footprint.source.width,
      footprint.source.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#101916';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const filterSupported = 'filter' in context;
  const bake = (blur: number) => {
    const padding = Math.ceil(blur * 4);
    const width = footprint.lengthM * pixelsPerMeter;
    const height = footprint.widthM * pixelsPerMeter;
    const blurred = document.createElement('canvas');
    blurred.width = Math.max(1, Math.ceil((width + padding * 2) * pixelRatio));
    blurred.height = Math.max(1, Math.ceil((height + padding * 2) * pixelRatio));
    const target = blurred.getContext('2d');
    if (!target) return null;
    // Canvas filter is absent in WebKit. Draw the image outside the canvas and
    // offset only its blurred shadow back into view, avoiding a hard source edge.
    const shadowOffset = blurred.width * 2;
    if (filterSupported) target.filter = `blur(${blur * pixelRatio}px)`;
    else {
      target.shadowColor = '#101916';
      target.shadowBlur = blur * pixelRatio * 2;
      target.shadowOffsetX = shadowOffset;
    }
    target.drawImage(
      canvas,
      padding * pixelRatio - (filterSupported ? 0 : shadowOffset),
      padding * pixelRatio,
      width * pixelRatio,
      height * pixelRatio,
    );
    return { canvas: blurred, padding };
  };
  return {
    soft: bake(6),
    close: bake(1.5),
    pixelsPerMeter,
    lengthM: footprint.lengthM,
    widthM: footprint.widthM,
  };
}

export type GroundLight = { point: Vec2; radius: number; heightM: number };
export type ShadowCaster = { vertices: readonly Vec2[]; heightM: number; stationary?: boolean };

function convexHull(points: readonly Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: Vec2, b: Vec2, c: Vec2) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (values: readonly Vec2[]) => {
    const hull: Vec2[] = [];
    for (const p of values) {
      while (hull.length > 1 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0)
        hull.pop();
      hull.push(p);
    }
    return hull;
  };
  const lower = half(sorted),
    upper = half([...sorted].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Project the raised silhouette away from an elevated point source onto the ground plane. */
export function projectedShadow(light: GroundLight, caster: ShadowCaster): Vec2[] {
  if (caster.heightM <= 0 || caster.vertices.length < 3) return [];
  const height = Math.min(caster.heightM, light.heightM * 0.8);
  const factor = height / Math.max(0.1, light.heightM - height);
  const projected = caster.vertices.map((p) => {
    const dx = p.x - light.point.x,
      dy = p.y - light.point.y;
    const scale = Math.min(factor, (light.radius * 1.5) / Math.max(1, Math.hypot(dx, dy)));
    return { x: p.x + dx * scale, y: p.y + dy * scale };
  });
  return convexHull([...caster.vertices, ...projected]);
}

/** Per-source occlusion: another lamp can fill a shadow instead of multiplying black decals. */
export class GroundLighting {
  private pool?: HTMLCanvasElement;
  private work?: HTMLCanvasElement;
  private prepare() {
    if (this.pool && this.work) return;
    this.pool = document.createElement('canvas');
    this.work = document.createElement('canvas');
    this.pool.width = this.pool.height = this.work.width = this.work.height = 512;
    const c = this.pool.getContext('2d')!;
    const glow = c.createRadialGradient(256, 256, 0, 256, 256, 256);
    glow.addColorStop(0, 'rgba(210,204,180,0.29)');
    glow.addColorStop(0.12, 'rgba(206,202,181,0.24)');
    glow.addColorStop(0.34, 'rgba(196,197,186,0.14)');
    glow.addColorStop(0.6, 'rgba(178,187,191,0.055)');
    glow.addColorStop(0.82, 'rgba(166,178,191,0.012)');
    glow.addColorStop(1, 'rgba(166,178,191,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, 512, 512);
  }
  private stationary = new Map<string, { signature: string; canvas: HTMLCanvasElement }>();
  private identities = new WeakMap<readonly Vec2[], number>();
  private nextIdentity = 1;
  private occlude(
    ctx: CanvasRenderingContext2D,
    light: GroundLight,
    casters: readonly ShadowCaster[],
  ) {
    ctx.save();
    const scale = 256 / light.radius;
    ctx.translate(256 - light.point.x * scale, 256 - light.point.y * scale);
    ctx.scale(scale, scale);
    ctx.globalCompositeOperation = 'destination-out';
    for (const caster of casters) {
      const center = caster.vertices.reduce(
        (p, v) => ({
          x: p.x + v.x / caster.vertices.length,
          y: p.y + v.y / caster.vertices.length,
        }),
        { x: 0, y: 0 },
      );
      const distance = Math.hypot(center.x - light.point.x, center.y - light.point.y);
      if (distance < 18 || distance > light.radius + 120) continue;
      const shadow = projectedShadow(light, caster);
      if (shadow.length < 3) continue;
      // A larger apparent emitter softens the silhouette with distance from the light.
      ctx.filter = `blur(${Math.max(0.6, (4 + distance * 0.016) * scale)}px)`;
      const height = Math.min(caster.heightM, light.heightM * 0.8);
      const reach = height / Math.max(0.1, light.heightM - height);
      const fade = ctx.createLinearGradient(
        center.x,
        center.y,
        center.x + (center.x - light.point.x) * reach,
        center.y + (center.y - light.point.y) * reach,
      );
      fade.addColorStop(0, 'rgba(0,0,0,0.76)');
      fade.addColorStop(0.65, 'rgba(0,0,0,0.46)');
      fade.addColorStop(1, 'rgba(0,0,0,0.08)');
      ctx.fillStyle = fade;
      ctx.beginPath();
      shadow.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }
  draw(
    c: CanvasRenderingContext2D,
    scroll: Vec2,
    lights: readonly GroundLight[],
    casters: readonly ShadowCaster[],
    intensity = 1,
    viewport?: { width: number; height: number },
  ) {
    this.prepare();
    const fixed = casters.filter((caster) => caster.stationary);
    const moving = casters.filter((caster) => !caster.stationary);
    const signature = fixed
      .map((caster) => {
        let id = this.identities.get(caster.vertices);
        if (id === undefined) {
          id = this.nextIdentity++;
          this.identities.set(caster.vertices, id);
        }
        return `${id}:${caster.heightM}`;
      })
      .join('|');
    c.save();
    c.globalCompositeOperation = 'screen';
    c.globalAlpha *= intensity;
    for (const light of lights) {
      if (
        viewport &&
        (light.point.x + light.radius < scroll.x ||
          light.point.y + light.radius < scroll.y ||
          light.point.x - light.radius > scroll.x + viewport.width ||
          light.point.y - light.radius > scroll.y + viewport.height)
      )
        continue;
      const key = `${light.point.x}:${light.point.y}:${light.radius}:${light.heightM}`;
      let baked = this.stationary.get(key);
      if (!baked) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 512;
        baked = { canvas, signature: '__unbuilt' };
        this.stationary.set(key, baked);
      }
      if (baked.signature !== signature) {
        const ctx = baked.canvas.getContext('2d')!;
        ctx.clearRect(0, 0, 512, 512);
        ctx.drawImage(this.pool!, 0, 0);
        this.occlude(ctx, light, fixed);
        baked.signature = signature;
      }
      const ctx = this.work!.getContext('2d')!;
      ctx.clearRect(0, 0, 512, 512);
      ctx.drawImage(baked.canvas, 0, 0);
      if (moving.length) this.occlude(ctx, light, moving);
      c.drawImage(
        this.work!,
        light.point.x - scroll.x - light.radius,
        light.point.y - scroll.y - light.radius,
        light.radius * 2,
        light.radius * 2,
      );
    }
    while (this.stationary.size > 12) this.stationary.delete(this.stationary.keys().next().value!);
    c.restore();
  }
}

const sunMaterials = new WeakMap<
  readonly Vec2[],
  { height: number; canvas: HTMLCanvasElement; left: number; top: number }
>();

/** A fixed sun direction gives daylight a different spatial light model from lamps. */
export function drawSunShadows(
  ctx: CanvasRenderingContext2D,
  scroll: Vec2,
  casters: readonly ShadowCaster[],
) {
  ctx.save();
  ctx.translate(-scroll.x, -scroll.y);
  ctx.fillStyle = '#101a2245';
  for (const caster of casters) {
    if (caster.heightM <= 0 || caster.vertices.length < 3) continue;
    const dx = caster.heightM * ppm * 0.72,
      dy = caster.heightM * ppm * 0.48;
    const shadow = convexHull([
      ...caster.vertices,
      ...caster.vertices.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    ]);
    if (caster.stationary) {
      let material = sunMaterials.get(caster.vertices);
      if (!material || material.height !== caster.heightM) {
        const pad = Math.ceil(8 + caster.heightM * 2);
        const left = Math.floor(Math.min(...shadow.map((p) => p.x)) - pad);
        const top = Math.floor(Math.min(...shadow.map((p) => p.y)) - pad);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(Math.max(...shadow.map((p) => p.x)) - left + pad);
        canvas.height = Math.ceil(Math.max(...shadow.map((p) => p.y)) - top + pad);
        const target = canvas.getContext('2d')!;
        target.translate(-left, -top);
        target.fillStyle = '#101a2245';
        target.filter = `blur(${2 + caster.heightM * 0.65}px)`;
        target.beginPath();
        shadow.forEach((p, i) => (i ? target.lineTo(p.x, p.y) : target.moveTo(p.x, p.y)));
        target.closePath();
        target.fill();
        material = { height: caster.heightM, canvas, left, top };
        sunMaterials.set(caster.vertices, material);
      }
      ctx.drawImage(material.canvas, material.left, material.top);
    } else {
      ctx.save();
      ctx.filter = `blur(${2 + caster.heightM * 0.65}px)`;
      ctx.beginPath();
      shadow.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
