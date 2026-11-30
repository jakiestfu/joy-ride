// Uneven hard cuts and clean holds: graphic stutters, with no tweening or oscillation.
export const logoHoverCuts = [
  0, 45, 105, 145, 225, 265, 335, 380, 475, 520, 610, 650, 750, 790, 890, 940, 1000,
] as const;
const strengths = [1, 0, 0.6, 1, 0, 0.45, 0, 0.9, 0, 0.65, 0, 1, 0, 0.55, 0.75, 0];

function random(seed: number, frame: number, channel: number) {
  let value = (seed ^ Math.imul(frame + 1, 0x9e3779b9) ^ Math.imul(channel, 0x85ebca6b)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return ((value ^ (value >>> 15)) >>> 0) / 0x100000000;
}

export function logoHoverMotion(
  elapsedMs: number,
  seed = 0,
): { x: number; y: number; rotation: number } | undefined {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= 1000) return undefined;
  let frame = logoHoverCuts.length - 1;
  while (elapsedMs < logoHoverCuts[frame]) frame--;
  const strength = strengths[frame];
  if (!strength) return { x: 0, y: 0, rotation: 0 };
  const direction = random(seed, frame, 1) < 0.5 ? -1 : 1;
  return {
    x: Math.round(direction * (3 + random(seed, frame, 2) * 3) * strength),
    y: Math.round((random(seed, frame, 3) * 4 - 2) * strength),
    rotation: (Math.round((random(seed, frame, 4) * 2 - 1) * strength * 4) * Math.PI) / 720,
  };
}
