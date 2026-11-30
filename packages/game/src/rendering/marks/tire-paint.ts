import { clamp, magnitude, minus, type Vec2 } from '../../vehicle/simulation';
import type { LiquidResidue } from '../../physics/liquid/liquid-config';
import { cloneState } from '../../state/clone-state';
import { liquidSpray } from '../fluid/liquid-spray';
import { liquidConfig } from '../../physics/liquid/liquid-config';

const colorCache = new Map<string, [number, number, number] | null>();
let colorContext: CanvasRenderingContext2D | null = null;

function literalChannels(color: string): [number, number, number] | null {
  const hex = color.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((value) => value + value).join('') : hex;
    return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16)) as [
      number,
      number,
      number,
    ];
  }
  const rgb = color.match(/^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/i);
  return rgb ? [clamp(+rgb[1], 0, 255), clamp(+rgb[2], 0, 255), clamp(+rgb[3], 0, 255)] : null;
}

function channels(color: string): [number, number, number] | null {
  const literal = literalChannels(color);
  if (literal) return literal;
  if (colorCache.has(color)) return colorCache.get(color)!;
  let parsed: [number, number, number] | null = null;
  if (typeof document !== 'undefined') {
    colorContext ??= document.createElement('canvas').getContext('2d');
    if (colorContext) {
      colorContext.fillStyle = '#010203';
      colorContext.fillStyle = color;
      if (colorContext.fillStyle !== '#010203') parsed = literalChannels(colorContext.fillStyle);
    }
  }
  colorCache.set(color, parsed);
  return parsed;
}

// RYB hue anchors make yellow + blue green, while preserving exact source RGB
// for a tire carrying only one pigment. Neutral oil/mud darkens the mixture.
const hueAnchors: readonly [number, number][] = [
  [0, 0],
  [60, 120],
  [120, 180],
  [240, 240],
  [300, 300],
  [360, 360],
];
function mapHue(hue: number, reverse = false) {
  const wrapped = ((hue % 360) + 360) % 360;
  for (let i = 1; i < hueAnchors.length; i++) {
    const [fromA, fromB] = hueAnchors[i - 1];
    const [toA, toB] = hueAnchors[i];
    const from = reverse ? fromB : fromA;
    const to = reverse ? toB : toA;
    if (wrapped <= to) {
      const t = (wrapped - from) / (to - from);
      return (reverse ? fromA + (toA - fromA) * t : fromB + (toB - fromB) * t) % 360;
    }
  }
  return 0;
}
function toHsl([red, green, blue]: readonly number[]) {
  const r = red / 255,
    g = green / 255,
    b = blue / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min;
  const light = (max + min) / 2;
  if (delta === 0) return { hue: 0, saturation: 0, light };
  const saturation = delta / (1 - Math.abs(2 * light - 1));
  const hue =
    max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, saturation, light };
}
function fromHsl(hue: number, saturation: number, light: number) {
  const chroma = (1 - Math.abs(2 * light - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const segment = Math.floor(hue / 60) % 6;
  const rgb = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ][segment];
  const offset = light - chroma / 2;
  return `rgb(${rgb.map((channel) => Math.round((channel + offset) * 255)).join(' ')})`;
}
function mixPigments(pigments: readonly { color: string; strength: number }[]) {
  const active = pigments.filter((pigment) => pigment.strength > 0 && channels(pigment.color));
  if (!active.length) return pigments.at(-1)?.color ?? 'rgb(0 0 0)';
  if (active.length === 1) return `rgb(${channels(active[0].color)!.join(' ')})`;
  let x = 0,
    y = 0,
    light = 0,
    saturation = 0,
    weight = 0;
  for (const pigment of active) {
    const hsl = toHsl(channels(pigment.color)!);
    const hue = (mapHue(hsl.hue) * Math.PI) / 180;
    const chromatic = pigment.strength * hsl.saturation;
    x += Math.cos(hue) * chromatic;
    y += Math.sin(hue) * chromatic;
    light += hsl.light * pigment.strength;
    saturation += chromatic;
    weight += pigment.strength;
  }
  const hue = mapHue(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, true);
  return fromHsl(hue, Math.min(1, saturation / weight), light / weight);
}

export function mixTireColors(
  first: string,
  second: string,
  firstStrength = 1,
  secondStrength = 1,
) {
  return mixPigments([
    { color: first, strength: firstStrength },
    { color: second, strength: secondStrength },
  ]);
}

export type TirePaintSource = {
  /** Stable identity for a liquid patch whose sampled color may vary at its edges. */
  id?: string;
  /** CSS color deposited by the surface. */
  color: string;
  /** Maximum coverage of a fresh mark, from 0 to 1. */
  opacity: number;
  /** Distance this tire can carry the color after leaving the surface. */
  distanceM: number;
  material?: LiquidResidue;
};

type TirePigment = TirePaintSource & { remaining: number };

export type TirePaintMark = Pick<TirePaintSource, 'color' | 'opacity' | 'material'> & {
  phaseM?: number;
  wetness?: number;
  slip?: number;
  from: Vec2;
  point: Vec2;
  angle: number;
  widthM: number;
  /** Distance along a tire-deposited exit film; negative values are still inside the source. */
  exit?: { fromM: number; toM: number; lengthM: number; leadInM?: number };
  /** Mixed paint over a fresh pool is composited above that pool. */
  overPuddle?: boolean;
  /** Settled spray shares the tread tile archive, without creating a liquid pool. */
  droplet?: { aspect: number };
};

/** Each tire independently picks up surface color and carries it onto the road. */
export class TirePaint {
  private coatings = new Map<number, Map<string, TirePigment>>();
  private previous = new Map<number, Vec2>();
  private travelM = new Map<number, number>();
  private previousLayer = new Map<number, boolean>();
  private wetPaths = new Map<number, { marks: TirePaintMark[]; distanceM: number }>();
  private exits = new Map<number, { distanceM: number; lengthM: number }>();
  private sprayRemainder = new Map<number, number>();
  readonly marks: TirePaintMark[] = [];
  private markCount = 0;

  captureState() {
    return cloneState({
      coatings: this.coatings,
      previous: this.previous,
      travelM: this.travelM,
      previousLayer: this.previousLayer,
      wetPaths: this.wetPaths,
      exits: this.exits,
      sprayRemainder: this.sprayRemainder,
      marks: this.marks,
      markCount: this.markCount,
    });
  }
  restoreState(state: ReturnType<TirePaint['captureState']>) {
    const restored = cloneState(state);
    this.coatings = restored.coatings;
    this.previous = restored.previous;
    this.travelM = restored.travelM;
    this.previousLayer = restored.previousLayer;
    this.wetPaths = restored.wetPaths;
    this.exits = restored.exits;
    this.sprayRemainder = restored.sprayRemainder;
    this.marks.length = 0;
    for (const mark of restored.marks) this.marks.push(mark);
    this.markCount = restored.markCount;
  }

  get totalMarks() {
    return this.markCount;
  }

  get managedBytes() {
    return (
      this.marks.length * 136 +
      this.travelM.size * 16 +
      [...this.coatings.values()].reduce((sum, pigments) => sum + pigments.size * 72, 0) +
      this.previous.size * 24 +
      this.previousLayer.size * 8 +
      [...this.wetPaths.values()].reduce((sum, path) => sum + path.marks.length * 160, 0) +
      this.exits.size * 24 +
      this.sprayRemainder.size * 16
    );
  }

  reset() {
    this.travelM.clear();
    this.coatings.clear();
    this.previous.clear();
    this.previousLayer.clear();
    this.wetPaths.clear();
    this.exits.clear();
    this.sprayRemainder.clear();
    this.marks.length = 0;
    this.markCount = 0;
  }

  step(distancesM: readonly number[]) {
    distancesM.forEach((distance, index) =>
      this.travelM.set(index, (this.travelM.get(index) ?? 0) + Math.max(0, distance)),
    );
    for (const [index, pigments] of this.coatings) {
      const driven = Math.max(0, distancesM[index] ?? 0);
      for (const [key, pigment] of pigments) {
        pigment.remaining = Math.max(0, pigment.remaining - driven);
        if (pigment.remaining === 0) pigments.delete(key);
      }
      if (pigments.size === 0) {
        this.coatings.delete(index);
        this.previous.delete(index);
        this.previousLayer.delete(index);
        this.wetPaths.delete(index);
        this.exits.delete(index);
      }
    }
  }

  touch(index: number, source: TirePaintSource | null) {
    if (!source || source.opacity <= 0 || source.distanceM <= 0) return;
    let pigments = this.coatings.get(index);
    if (!pigments) {
      pigments = new Map();
      this.coatings.set(index, pigments);
    }
    const key = source.id ?? source.color;
    const previous = pigments.get(key);
    pigments.set(key, {
      ...source,
      // A thin edge sample must not erase the strong coat picked up at the
      // center of the same pool as the tire exits it.
      opacity: Math.max(previous?.opacity ?? 0, clamp(source.opacity, 0, 1)),
      remaining: source.distanceM,
    });
    // An overlapping puddle can vary in sampled color. Keep a bounded palette.
    if (pigments.size > 16) {
      const weakest = [...pigments.entries()]
        .filter(([entry]) => entry !== key)
        .sort(
          (a, b) =>
            (a[1].opacity * a[1].remaining) / a[1].distanceM -
            (b[1].opacity * b[1].remaining) / b[1].distanceM,
        )[0];
      if (weakest) pigments.delete(weakest[0]);
    }
  }

  /** Wash one tire without erasing marks already left on the road. */
  wash(index: number, freshSources: readonly TirePaintSource[] = []) {
    const pigments = this.coatings.get(index);
    if (pigments && freshSources.length) {
      const fresh = new Set(freshSources.map((source) => source.id ?? source.color));
      for (const key of pigments.keys()) if (!fresh.has(key)) pigments.delete(key);
      // Colored water washes old contaminants while retaining its own physical wheel path.
      if (pigments.size) return;
    }
    this.coatings.delete(index);
    this.previous.delete(index);
    this.previousLayer.delete(index);
    this.sprayRemainder.delete(index);
    this.wetPaths.delete(index);
    this.exits.delete(index);
  }

  /** Throw carried pigment even when its source is an HTML element, not a liquid field. */
  splatter(
    index: number,
    point: Vec2,
    direction: Vec2,
    radiusPx: number,
    amount: number,
    energy: number,
    pixelsPerMeter: number,
  ) {
    const coat = this.coating(index);
    if (!coat || amount <= 0 || pixelsPerMeter <= 0) return;
    const thickness = liquidConfig.paint.thickness;
    const total =
      (this.sprayRemainder.get(index) ?? 0) +
      amount * (9 + (1 - thickness) * 7) * (coat.material?.spray ?? 0.5);
    const count = Math.min(24, Math.floor(total));
    this.sprayRemainder.set(index, total - Math.floor(total));
    for (const drop of liquidSpray(point, direction, radiusPx, count, energy, thickness)) {
      const stretch = 1 + drop.angularity * 1.7;
      const at = { x: drop.x, y: drop.y };
      this.marks.push({
        from: at,
        point: at,
        angle: Math.atan2(direction.y, direction.x),
        widthM: (drop.radius * 2 * stretch) / (pixelsPerMeter * 0.76),
        color: coat.color,
        opacity: coat.opacity * drop.opacity,
        droplet: { aspect: (0.5 + Math.random() * 0.45) / stretch },
      });
      this.markCount++;
    }
    if (this.marks.length > 30000) this.marks.splice(0, 1000);
  }

  /** Retain the real wheel path under a wet surface, without painting tracks across its center.
   * On exit, a short immutable film bridges the settling liquid and the rolling tread.
   */
  trackWet(
    index: number,
    point: Vec2,
    angle: number,
    widthM: number,
    pixelsPerMeter: number,
    slip = 0,
    overPuddle = false,
  ) {
    const coat = this.coating(index);
    if (!coat) {
      this.pauseTrack(index);
      return;
    }
    const previous = this.previous.get(index);
    let path = this.wetPaths.get(index);
    if (!path || !previous || magnitude(minus(point, previous)) >= 1.5 * pixelsPerMeter) {
      path = { marks: [], distanceM: 0 };
      this.wetPaths.set(index, path);
      if (overPuddle) {
        this.marks.push({
          ...coat,
          from: { ...point },
          point: { ...point },
          angle,
          widthM,
          phaseM: this.travelM.get(index) ?? 0,
          slip: clamp(slip, 0, 1),
          overPuddle: true,
        });
        this.markCount++;
      }
    } else {
      const last = path.marks.at(-1);
      // Coalesce sub-pixel travel, retaining both the actual exit point and bends in the trajectory.
      const merge = last && magnitude(minus(last.point, last.from)) / pixelsPerMeter < 0.02;
      const from = merge ? last.from : previous;
      if (merge) path.distanceM -= magnitude(minus(last.point, last.from)) / pixelsPerMeter;
      const distanceM = magnitude(minus(point, from)) / pixelsPerMeter;
      const mark: TirePaintMark = {
        ...coat,
        from: { ...from },
        point: { ...point },
        angle,
        widthM,
        phaseM: (this.travelM.get(index) ?? 0) - distanceM,
        slip: clamp(slip, 0, 1),
      };
      if (merge) path.marks[path.marks.length - 1] = mark;
      else path.marks.push(mark);
      path.distanceM += distanceM;
      if (overPuddle && distanceM >= 0.02) {
        this.marks.push({ ...mark, overPuddle: true });
        this.markCount++;
        if (this.marks.length > 30000) this.marks.splice(0, 1000);
      }
      const retainM = Math.max(0.5, widthM * 6);
      while (path.marks.length > 1 && (path.distanceM > retainM || path.marks.length > 128)) {
        const retired = path.marks.shift()!;
        path.distanceM -= magnitude(minus(retired.point, retired.from)) / pixelsPerMeter;
      }
    }
    this.exits.delete(index);
    this.previous.set(index, { ...point });
    this.previousLayer.set(index, false);
  }

  /** Break contact history for teleports, washing, ghosts or disabled effects. */
  pauseTrack(index: number) {
    this.wetPaths.delete(index);
    this.exits.delete(index);
    this.previous.delete(index);
    this.previousLayer.delete(index);
  }

  track(
    index: number,
    point: Vec2,
    angle: number,
    widthM: number,
    pixelsPerMeter: number,
    overPuddle = false,
    slip = 0,
  ) {
    const coat = this.coating(index);
    if (!coat) return;
    const previous = this.previous.get(index);
    const distance = previous ? magnitude(minus(point, previous)) : 0;
    const spacingM = this.wetPaths.has(index) || this.exits.has(index) ? 0.01 : 0.05;
    if (previous && distance < spacingM * pixelsPerMeter) return;
    const connected = previous && distance < 1.5 * pixelsPerMeter;
    const path = this.wetPaths.get(index);
    if (path && connected) {
      const lengthM = Math.max(0.35, widthM * (2 + 4 * (coat.material?.film ?? 0.6)));
      let atM = -path.distanceM;
      for (const mark of path.marks) {
        const toM = atM + magnitude(minus(mark.point, mark.from)) / pixelsPerMeter;
        this.marks.push({
          ...mark,
          overPuddle: false,
          exit: { fromM: atM, toM, lengthM, leadInM: path.distanceM },
        });
        this.markCount++;
        atM = toM;
      }
      this.exits.set(index, { distanceM: 0, lengthM });
    } else if (!connected) this.exits.delete(index);
    this.wetPaths.delete(index);
    const exit = this.exits.get(index);
    const exitFilm =
      exit && exit.distanceM < exit.lengthM
        ? {
            fromM: exit.distanceM,
            toM: exit.distanceM + distance / pixelsPerMeter,
            lengthM: exit.lengthM,
          }
        : undefined;
    if (exit) {
      exit.distanceM += distance / pixelsPerMeter;
      if (exit.distanceM >= exit.lengthM) this.exits.delete(index);
    }
    this.marks.push({
      from: connected ? { ...previous } : { ...point },
      point: { ...point },
      angle,
      widthM,
      phaseM:
        (this.travelM.get(index) ?? 0) -
        (connected ? magnitude(minus(point, previous)) / pixelsPerMeter : 0),
      wetness: coat.wetness,
      material: coat.material,
      slip: clamp(slip, 0, 1),
      color: coat.color,
      opacity: coat.opacity,
      overPuddle,
      exit: exitFilm,
    });
    this.markCount++;
    this.previous.set(index, { ...point });
    this.previousLayer.set(index, overPuddle);
    // Evict in batches so a long drive does not shift 30,000 entries per mark.
    if (this.marks.length > 30000) this.marks.splice(0, 1000);
  }

  coating(index: number) {
    const pigments = this.coatings.get(index);
    if (!pigments?.size) return null;
    const active = [...pigments.values()].map((pigment) => ({
      color: pigment.color,
      strength: pigment.opacity * clamp(pigment.remaining / pigment.distanceM, 0, 1),
    }));
    const dominant = [...pigments.values()].sort(
      (a, b) => (b.opacity * b.remaining) / b.distanceM - (a.opacity * a.remaining) / a.distanceM,
    )[0];
    const wetness = clamp(dominant.remaining / dominant.distanceM, 0, 1);
    return {
      material: dominant.material,
      wetness,
      color: mixPigments(active),
      opacity:
        Math.max(...active.map((pigment) => pigment.strength)) *
        Math.pow(wetness, Math.max(0, (dominant.material?.drain ?? 1) - 1)),
      remaining: Math.max(...[...pigments.values()].map((pigment) => pigment.remaining)),
      distanceM: Math.max(...[...pigments.values()].map((pigment) => pigment.distanceM)),
    };
  }
}

export { drawLiquidTread } from '../fluid/liquid-tread';
