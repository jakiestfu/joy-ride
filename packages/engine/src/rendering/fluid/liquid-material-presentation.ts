import {
  liquidConceptMaterial,
  liquidFinishes,
  type LiquidColor,
  type LiquidKind,
} from '../../physics/liquid/liquid-config';

export type LiquidAppearance = {
  gloss: number;
  relief: number;
  film: number;
  grain: number;
  emission: number;
  emissionColor: LiquidColor;
  shaded: boolean;
};

/** Material appearance derives from the shared shape; it never owns wet coverage. */
export function liquidAppearance(kind: LiquidKind): LiquidAppearance {
  const finish = liquidFinishes[kind];
  const concept = kind === 'paint' ? null : liquidConceptMaterial(kind);
  const gloss = Math.max(finish?.gloss ?? 0, (concept?.surface?.clearcoat ?? 0) * 0.5);
  const relief = Math.max(finish?.relief ?? 0, (concept?.surface?.microRelief ?? 0) * 0.7);
  const film = Math.max(finish?.film ?? 0, concept?.iridescence ?? 0);
  const grain = Math.max(finish?.grain ?? 0, concept?.sediment ?? 0);
  const emission = concept?.atmosphere?.emission ?? 0;
  return {
    gloss,
    relief,
    film,
    grain,
    emission,
    emissionColor: concept?.atmosphere?.emissionColor ?? [0, 0, 0],
    shaded: gloss + relief + film + grain + emission > 0,
  };
}

export function presentLiquidPixel(
  appearance: LiquidAppearance,
  color: LiquidColor,
  x: number,
  y: number,
  edgeX: number,
  edgeY: number,
): LiquidColor {
  if (!appearance.shaded) return color;
  const glint = Math.max(0, -edgeX * 0.55 - edgeY * 0.8) * appearance.gloss * 82;
  const ripples = Math.sin(x * 0.16 + y * 0.08) * appearance.relief * 8;
  const hue = Math.sin(x * 0.095 + y * 0.13 + edgeX * 3) * appearance.film * 27;
  const noise = ((Math.sin(x * 127.1 + y * 311.7) * 43758.5453) % 1) * appearance.grain * 12;
  const light = glint + ripples + noise;
  const emission = appearance.emission * 0.22;
  const channel = (value: number, index: number, film: number) =>
    Math.max(0, Math.min(255, value + light + film + appearance.emissionColor[index] * emission));
  return [
    channel(color[0], 0, hue),
    channel(color[1], 1, -hue * 0.65),
    channel(color[2], 2, hue * 0.8),
  ];
}
