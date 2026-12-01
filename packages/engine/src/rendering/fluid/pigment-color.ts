import type { LiquidColor } from '../../physics/liquid/liquid-config';

/** Nonnegative pigment moments: encoded RYB hue vector, saturation, lightness.
 * The GPU transports their mass. RYB follows the same artist-color convention
 * as tire pickup: yellow and blue blend green, while complementary pigments
 * lose chroma and darken. This is an economical pigment-mixing approximation.
 */
export type PigmentColor = readonly [number, number, number, number];
const anchors = [
  [0, 0],
  [60, 120],
  [120, 180],
  [240, 240],
  [300, 300],
  [360, 360],
];
function mapHue(hue: number, reverse = false) {
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1],
      b = anchors[i];
    const from = reverse ? a[1] : a[0],
      to = reverse ? b[1] : b[0];
    if (hue <= to)
      return (
        (reverse ? a[0] : a[1]) +
        ((hue - from) / (to - from)) * ((reverse ? b[0] : b[1]) - (reverse ? a[0] : a[1]))
      );
  }
  return hue;
}
export function colorToPigment(color: LiquidColor): PigmentColor {
  const [r, g, b] = color.map((value) => value / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min;
  const light = (max + min) * 0.5;
  const sat = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1));
  let hue =
    delta === 0
      ? 0
      : max === r
        ? ((g - b) / delta) % 6
        : max === g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
  hue = (mapHue((hue * 60 + 360) % 360) * Math.PI) / 180;
  return [0.5 + 0.5 * Math.cos(hue) * sat, 0.5 + 0.5 * Math.sin(hue) * sat, sat, light];
}
export function pigmentToColor(pigment: PigmentColor): LiquidColor {
  const vx = pigment[0] * 2 - 1;
  const vy = pigment[1] * 2 - 1;
  const saturation = Math.max(0, Math.min(1, pigment[2]));
  const coherence = Math.max(0, Math.min(1, Math.hypot(vx, vy) / Math.max(saturation, 1e-6)));
  const s = saturation * Math.min(1, Math.sqrt(coherence * 2));
  const light =
    Math.max(0, Math.min(1, pigment[3])) * (saturation > 1e-6 ? 0.65 + 0.35 * coherence : 1);
  const hue = mapHue(((Math.atan2(vy, vx) * 180) / Math.PI + 360) % 360, true);
  const chroma = (1 - Math.abs(2 * light - 1)) * s;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const sector = Math.floor(hue / 60) % 6;
  let red = 0,
    green = 0,
    blue = 0;
  switch (sector) {
    case 0:
      red = chroma;
      green = x;
      break;
    case 1:
      red = x;
      green = chroma;
      break;
    case 2:
      green = chroma;
      blue = x;
      break;
    case 3:
      green = x;
      blue = chroma;
      break;
    case 4:
      red = x;
      blue = chroma;
      break;
    default:
      red = chroma;
      blue = x;
  }
  const base = light - chroma * 0.5;
  return [
    Math.max(0, Math.min(255, (red + base) * 255)),
    Math.max(0, Math.min(255, (green + base) * 255)),
    Math.max(0, Math.min(255, (blue + base) * 255)),
  ];
}
