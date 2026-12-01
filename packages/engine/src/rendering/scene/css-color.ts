import {
  useMode as registerColorSpace,
  modeRgb,
  modeLrgb,
  modeHsl,
  modeHwb,
  modeLab,
  modeLch,
  modeOklab,
  modeOklch,
  modeP3,
  modeA98,
  modeProphoto,
  modeRec2020,
  modeXyz50,
  modeXyz65,
} from 'culori/fn';

// Register CSS Color 4 spaces explicitly; the default Culori entry registers every
// space and defeats tree shaking. Conversion-only/experimental modes stay out.
const rgb = registerColorSpace(modeRgb);
registerColorSpace(modeLrgb);
registerColorSpace(modeHsl);
registerColorSpace(modeHwb);
registerColorSpace(modeLab);
registerColorSpace(modeLch);
registerColorSpace(modeOklab);
const oklch = registerColorSpace(modeOklch);
registerColorSpace(modeP3);
registerColorSpace(modeA98);
registerColorSpace(modeProphoto);
registerColorSpace(modeRec2020);
registerColorSpace(modeXyz50);
registerColorSpace(modeXyz65);

type Resolved = Readonly<{
  paint: Readonly<{ color: string; alpha: number }>;
  appearance: Readonly<{ lightness: number; chroma: number; alpha: number }>;
}>;
const colors = new Map<string, Resolved | null>();
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function resolve(value: string): Resolved | null {
  const text = value.trim().toLowerCase();
  if (!text || text === 'transparent') return null;
  if (colors.has(text)) return colors.get(text)!;
  const parsed = rgb(text);
  let result: Resolved | null = null;
  if (parsed) {
    const channels = [parsed.r ?? 0, parsed.g ?? 0, parsed.b ?? 0];
    const alpha = parsed.alpha ?? 1;
    if ([...channels, alpha].every(Number.isFinite)) {
      const [r, g, b] = channels.map(clamp);
      const opacity = clamp(alpha);
      // Classify the visible sRGB pigment, including clipping for wide-gamut input.
      const perceptual = oklch({ mode: 'rgb', r, g, b });
      result = Object.freeze({
        paint: Object.freeze({
          color: `rgb(${[r, g, b].map((n) => Math.round(n * 255)).join(' ')})`,
          alpha: opacity,
        }),
        appearance: Object.freeze({
          lightness: perceptual.l,
          chroma: perceptual.c,
          alpha: opacity,
        }),
      });
    }
  }
  if (colors.size >= 256) colors.delete(colors.keys().next().value!);
  colors.set(text, result);
  return result;
}

/** Resolve absolute CSS colors identically in Node and browsers, without Canvas readback. */
export function resolveCssColor(value: string) {
  return resolve(value)?.paint ?? null;
}

/** Perceptual appearance of the displayed pigment, cached alongside its paint color. */
export function cssColorAppearance(value: string) {
  return resolve(value)?.appearance ?? null;
}
