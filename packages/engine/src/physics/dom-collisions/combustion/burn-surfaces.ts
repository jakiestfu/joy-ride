import type { Renderer } from '../../../rendering/renderer';
import type { FlamethrowerProfile } from '../../../vehicle/presets';
import type { Rect } from '../../artwork/artwork-types';
import { burnOpacity } from '../../combustion/burn-opacity';
import { fireExposure, type FireSource } from '../../combustion/fire-transfer';
import { FireSourceIndex } from '../../combustion/fire-source-index';
import { elementContains, elementLocal, type ElementBox } from '../contact/element-shape';

type Profile = Required<FlamethrowerProfile>;
type BurnSurface = {
  element: HTMLElement;
  rect: Rect;
  alpha: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  exposure: number;
  touched: boolean;
  age: number | null;
  origin: { x: number; y: number };
  profile: Profile;
  signature: string;
  originalOpacity: string;
  initialOpacity: number;
  ownedOpacity?: string;
};

function transparentColor(value: string) {
  return (
    !value ||
    value === 'transparent' ||
    /^rgba\([^,]+,[^,]+,[^,]+,\s*0(?:\.0+)?\s*\)$/.test(value) ||
    /^rgba?\([^)]*\/\s*0(?:\.0+)?%?\s*\)$/.test(value)
  );
}

function visiblePaint(style: CSSStyleDeclaration) {
  const filled =
    (!!style.backgroundImage && style.backgroundImage !== 'none') ||
    !transparentColor(style.backgroundColor);
  const border = [
    ['borderTopWidth', 'borderTopStyle', 'borderTopColor'],
    ['borderRightWidth', 'borderRightStyle', 'borderRightColor'],
    ['borderBottomWidth', 'borderBottomStyle', 'borderBottomColor'],
    ['borderLeftWidth', 'borderLeftStyle', 'borderLeftColor'],
  ].some(
    ([width, kind, color]) =>
      parseFloat(style[width as keyof CSSStyleDeclaration] as string) > 0 &&
      style[kind as keyof CSSStyleDeclaration] !== 'none' &&
      !transparentColor(style[color as keyof CSSStyleDeclaration] as string),
  );
  return { filled, border };
}

/** Rasterize the CSS box silhouette once per measured shape and style revision. */
function boxMask(rect: Rect, geometry: ElementBox, style: CSSStyleDeclaration) {
  const paint = visiblePaint(style);
  if (!paint.filled && !paint.border) return null;
  const pixelWidth = Math.max(1, Math.min(512, Math.ceil(rect.width)));
  const pixelHeight = Math.max(1, Math.min(512, Math.ceil(rect.height)));
  const alpha = new Uint8Array(pixelWidth * pixelHeight);
  const border = [
    parseFloat(style.borderTopWidth) || 0,
    parseFloat(style.borderRightWidth) || 0,
    parseFloat(style.borderBottomWidth) || 0,
    parseFloat(style.borderLeftWidth) || 0,
  ];
  for (let y = 0; y < pixelHeight; y++)
    for (let x = 0; x < pixelWidth; x++) {
      const point = {
        x: rect.x + ((x + 0.5) / pixelWidth) * rect.width,
        y: rect.y + ((y + 0.5) / pixelHeight) * rect.height,
      };
      if (!elementContains(geometry, point)) continue;
      if (paint.filled) alpha[y * pixelWidth + x] = 255;
      else {
        const local = elementLocal(geometry, point);
        if (
          local.x < border[3] ||
          local.x > geometry.shape.width - border[1] ||
          local.y < border[0] ||
          local.y > geometry.shape.height - border[2]
        )
          alpha[y * pixelWidth + x] = 255;
      }
    }
  return { alpha, pixelWidth, pixelHeight };
}

export class DomBurnSurfaces {
  private surfaces = new Map<HTMLElement, BurnSurface>();

  get size() {
    return this.surfaces.size;
  }

  captureState() {
    return [...this.surfaces.values()].map((surface) => ({ ...surface }));
  }

  restoreState(state: ReturnType<DomBurnSurfaces['captureState']>) {
    this.reset();
    for (const saved of state) {
      const surface = { ...saved, alpha: saved.alpha.slice() };
      this.surfaces.set(surface.element, surface);
      if (surface.ownedOpacity !== undefined) surface.element.style.opacity = surface.ownedOpacity;
    }
  }

  reset() {
    for (const surface of this.surfaces.values())
      if (
        surface.ownedOpacity !== undefined &&
        surface.element.style.opacity === surface.ownedOpacity
      )
        surface.element.style.opacity = surface.originalOpacity;
    this.surfaces.clear();
  }

  sync(
    elements: readonly Element[],
    measure: (element: HTMLElement) => { rect: Rect; geometry: ElementBox | null },
    profile: (element: HTMLElement) => Profile,
  ) {
    const active = new Set<HTMLElement>();
    for (const element of elements) {
      if (!(element instanceof HTMLElement) || !element.isConnected) continue;
      const { rect, geometry } = measure(element);
      if (!geometry || rect.width <= 0 || rect.height <= 0) continue;
      const style = getComputedStyle(element);
      if (!visiblePaint(style).filled && !visiblePaint(style).border) continue;
      const signature = JSON.stringify([
        rect.width,
        rect.height,
        geometry.shape,
        geometry.box.halfX,
        geometry.box.halfY,
        style.backgroundColor,
        style.backgroundImage,
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ]);
      active.add(element);
      const previous = this.surfaces.get(element);
      if (previous) {
        if (previous.signature !== signature) {
          const mask = boxMask(rect, geometry, style);
          if (mask) Object.assign(previous, mask);
          previous.signature = signature;
        }
        previous.origin = {
          x: previous.origin.x + rect.x - previous.rect.x,
          y: previous.origin.y + rect.y - previous.rect.y,
        };
        previous.rect = rect;
        previous.profile = profile(element);
      } else {
        const mask = boxMask(rect, geometry, style);
        if (!mask) continue;
        this.surfaces.set(element, {
          element,
          rect,
          ...mask,
          signature,
          exposure: 0,
          touched: false,
          age: null,
          origin: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
          profile: profile(element),
          originalOpacity: element.style.opacity,
          initialOpacity: Number.isFinite(Number(style.opacity)) ? Number(style.opacity) : 1,
        });
      }
    }
    for (const [element, surface] of this.surfaces)
      if (!active.has(element)) {
        if (surface.ownedOpacity !== undefined && element.style.opacity === surface.ownedOpacity)
          element.style.opacity = surface.originalOpacity;
        this.surfaces.delete(element);
      }
  }

  burningSources(): FireSource[] {
    const sources: FireSource[] = [];
    for (const surface of this.surfaces.values()) {
      if (surface.age === null || surface.age >= surface.profile.burnSeconds) continue;
      const { rect, profile } = surface;
      const frontSeconds = profile.spreadSeconds;
      const frontRadius =
        (surface.age / Math.max(0.01, frontSeconds)) * Math.hypot(rect.width, rect.height);
      sources.push({
        point: surface.origin,
        radiusPx: profile.spreadRadiusPx,
        spreadSeconds: profile.spreadSeconds,
        profile,
      });
      sources.push({
        point: surface.origin,
        bounds: rect,
        radiusPx: profile.spreadRadiusPx,
        spreadSeconds: profile.spreadSeconds,
        profile,
        mask: {
          alpha: surface.alpha,
          pixelWidth: surface.pixelWidth,
          pixelHeight: surface.pixelHeight,
          origin: surface.origin,
          frontRadius,
        },
      });
    }
    return sources;
  }

  expose(sources: FireSourceIndex, dt: number, onIgnite: (element: HTMLElement) => void) {
    for (const surface of this.surfaces.values()) {
      if (surface.age !== null) continue;
      let heat = 0;
      let origin = surface.origin;
      for (const source of sources.near(surface.rect)) {
        const amount = fireExposure(dt, source, surface.rect, surface.profile.spreadSeconds);
        if (amount > heat) {
          heat = amount;
          origin = source.point;
        }
      }
      if (!heat) continue;
      surface.touched = true;
      surface.exposure += heat * surface.profile.ignitionSeconds;
      if (surface.exposure + 1e-6 < surface.profile.ignitionSeconds) continue;
      this.ignite(surface, origin, onIgnite);
    }
  }

  private ignite(
    surface: BurnSurface,
    origin: { x: number; y: number },
    onIgnite: (element: HTMLElement) => void,
  ) {
    surface.age = 0;
    surface.origin = {
      x: Math.max(surface.rect.x, Math.min(surface.rect.x + surface.rect.width, origin.x)),
      y: Math.max(surface.rect.y, Math.min(surface.rect.y + surface.rect.height, origin.y)),
    };
    onIgnite(surface.element);
  }

  exposeSegment(
    from: { x: number; y: number },
    to: { x: number; y: number },
    radiusPx: number,
    dt: number,
    onIgnite: (element: HTMLElement) => void,
  ) {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(length / Math.max(1, radiusPx * 0.5)));
    const sources = Array.from({ length: steps + 1 }, (_, i) => ({
      point: {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      },
      radiusPx,
    }));
    const index = new FireSourceIndex(sources);
    for (const surface of this.surfaces.values()) {
      if (surface.age !== null) continue;
      let heat = 0;
      let origin = surface.origin;
      for (const source of index.near(surface.rect)) {
        const amount = fireExposure(1, source, surface.rect, 1);
        if (amount > heat) {
          heat = amount;
          origin = source.point;
        }
      }
      if (!heat) continue;
      surface.touched = true;
      surface.exposure += dt * heat;
      if (surface.exposure + 1e-6 >= surface.profile.ignitionSeconds)
        this.ignite(surface, origin, onIgnite);
    }
  }

  advance(dt: number, renderer: Renderer) {
    for (const surface of this.surfaces.values()) {
      if (surface.age === null) {
        if (!surface.touched) surface.exposure = Math.max(0, surface.exposure - dt * 0.2);
        surface.touched = false;
        continue;
      }
      if (surface.age >= surface.profile.burnSeconds) continue;
      surface.age += dt;
      const duration = Math.max(0.01, surface.profile.burnSeconds);
      const opacity = burnOpacity(surface.age / duration, 0.3, 1);
      if (
        surface.ownedOpacity === undefined ||
        surface.element.style.opacity === surface.ownedOpacity
      ) {
        surface.ownedOpacity = String(surface.initialOpacity * opacity);
        surface.element.style.opacity = surface.ownedOpacity;
      }
      const rect = surface.rect;
      renderer.emitSceneFire(
        {
          key: surface,
          alpha: surface.alpha,
          pixelWidth: surface.pixelWidth,
          pixelHeight: surface.pixelHeight,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          origin: surface.origin,
          age: surface.age,
          farthest: Math.max(1, Math.hypot(rect.width, rect.height)),
          spreadSeconds: surface.profile.spreadSeconds,
          burnSeconds: duration,
          smokeRate: surface.profile.smokePerSecond,
        },
        dt,
      );
    }
  }
}
