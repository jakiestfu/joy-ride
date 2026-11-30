import {
  liquidFamily,
  liquidResidue,
  type LiquidColor,
  type LiquidKind,
} from '../../physics/liquid/liquid-config';
import type { Vec2 } from '../../vehicle/simulation';

export type LiquidSplatterDrop = {
  point: Vec2;
  radius: number;
  color: LiquidColor;
  opacity: number;
  angle: number;
  angularity: number;
  seed: number;
  age: number;
};

export function splatterReach(drop: LiquidSplatterDrop) {
  return drop.radius * (1.8 + drop.angularity * 1.7);
}

/** The fine directional mist and irregular impact stamps from the original liquid renderer. */
export function drawLiquidSplatter(
  context: CanvasRenderingContext2D,
  kind: LiquidKind,
  drop: LiquidSplatterDrop,
) {
  const { radius, angularity, seed } = drop;
  context.save();
  context.translate(drop.point.x, drop.point.y);
  context.rotate(drop.angle);
  context.fillStyle = `rgb(${drop.color.join(' ')})`;
  const water = liquidFamily(kind) === 'water';
  context.globalAlpha =
    drop.opacity * (water ? Math.min(1, Math.max(0, (0.65 - drop.age) / 0.25)) : 1);

  if (water) {
    context.beginPath();
    context.arc(0, 0, radius, 0, Math.PI * 2);
    context.fill();
    context.restore();
    return;
  }

  if (radius < 0.45) {
    context.beginPath();
    context.ellipse(
      0,
      0,
      radius * (1 + angularity * 1.7),
      radius * (0.5 + seed * 0.45),
      0,
      0,
      Math.PI * 2,
    );
    context.fill();
    context.restore();
    return;
  }

  const material = liquidResidue(kind);
  const impact = Math.min(1.6, angularity * (0.5 + material.impact));
  const phase = seed * Math.PI * 2;
  const lobes = 5 + Math.floor(seed * 3);
  const size = radius * (1 + impact * 0.18);
  context.globalAlpha *= 0.72 + material.coverage * 0.28;
  const edge = (index: number) => {
    const angle = (index / 18) * Math.PI * 2;
    const finger = Math.pow(Math.max(0, Math.sin(angle * lobes + phase)), 6) * impact * 0.6;
    const reach = size * (0.86 + 0.12 * Math.sin(angle * 3 + phase) + finger);
    return { x: Math.cos(angle) * reach * (1 + impact * 0.3), y: Math.sin(angle) * reach };
  };
  const first = edge(0);
  const last = edge(17);
  context.beginPath();
  context.moveTo((first.x + last.x) / 2, (first.y + last.y) / 2);
  for (let index = 0; index < 18; index++) {
    const current = edge(index);
    const next = edge((index + 1) % 18);
    context.quadraticCurveTo(
      current.x,
      current.y,
      (current.x + next.x) / 2,
      (current.y + next.y) / 2,
    );
  }
  context.closePath();
  context.fill();

  if (radius > 0.55 && impact > 0.25) {
    context.strokeStyle = context.fillStyle;
    context.lineWidth = Math.max(0.12, radius * 0.15);
    for (let index = 0; index < 2; index++) {
      const angle = phase + index * 2.4;
      context.beginPath();
      context.moveTo(Math.cos(angle) * size * 0.7, Math.sin(angle) * size * 0.7);
      context.lineTo(
        Math.cos(angle) * size * (1.4 + impact),
        Math.sin(angle) * size * (1.4 + impact),
      );
      context.stroke();
    }
  }
  context.restore();
}
