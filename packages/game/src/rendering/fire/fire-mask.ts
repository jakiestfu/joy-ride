import type { Vec2 } from '../../vehicle/simulation';

/** A live piece of destructible ink that can feed GPU fire and embers. */
export type FireMask = {
  key: object;
  alpha: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  origin: Vec2;
  age: number;
  farthest: number;
  spreadSeconds: number;
  burnSeconds: number;
  smokeRate?: number;
  /** Scales fuel injection without enlarging the burning area. */
  intensity?: number;
  /** Keeps ignition at one fixed spot while health drains. */
  fixedRadius?: number;
  smokeOnly?: boolean;
  /** A short, full-footprint fuel burst when a combustible object explodes. */
  blastAge?: number;
  blastSeconds?: number;
  revision?: number;
};
