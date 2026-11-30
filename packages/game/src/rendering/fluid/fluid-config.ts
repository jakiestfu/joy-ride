import type { RuntimeOptions } from '../../options/catalog';
import type { Vec2 } from '../../vehicle/simulation';

export type FluidQuality = RuntimeOptions['game']['quality'];

/** Tire smoke is pale, slightly cool grey rather than soot-dark exhaust. */
export const naturalSmokeRgb = [214, 216, 215] as const;
export const naturalSmokeGl = naturalSmokeRgb.map((channel) => channel / 255);

export type FluidView = {
  origin: Vec2;
  scaleX: number;
  scaleY: number;
};

export type FluidBody = {
  center: Vec2;
  forward: Vec2;
  halfLength: number;
  halfWidth: number;
  velocity: Vec2;
  spin: number;
  /** Optional coupling strength for bodies that should stir a field gently. */
  influence?: number;
};

/** Solid obstacle in fluid-canvas pixel coordinates. */
export type FluidWall = { x: number; y: number; width: number; height: number };
