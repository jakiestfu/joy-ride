import type { DebrisParticle } from '../../effects/debris';

export type PaperVertex = { x: number; y: number; z: number };

/** A small inextensible strip integration: the edges can turn back over the sheet.
 * Two bending axes and a twist produce a curved surface rather than a rotating quad. */
export function paperVertex(p: DebrisParticle, u: number, v: number): PaperVertex {
  const width = p.size;
  const height = width * 0.74;
  let x = 0,
    y = 0,
    z = 0;
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const a = ((u * (i + 0.5)) / steps) * 2;
    const b = ((v * (i + 0.5)) / steps) * 2;
    const bendX = p.curlX * a * a * a + p.twist * v * 2 * a * a;
    const bendY = p.curlY * b * b * b - p.twist * u * 1.3 * b * b;
    x += (Math.cos(bendX) * width * u) / steps;
    y += (Math.cos(bendY) * height * v) / steps;
    z += (Math.sin(bendX) * width * u) / steps + (Math.sin(bendY) * height * v) / steps;
  }
  // A small dog ear remains part of the mesh, so it also changes face during a flip.
  const corner = Math.max(0, u + v - 0.62);
  z += corner * corner * width * (0.35 + p.fold);
  const c = Math.cos(p.tilt),
    s = Math.sin(p.tilt);
  return { x, y: y * c - z * s, z: y * s + z * c };
}
