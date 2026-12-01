import type { RuntimeOptions } from '../../options/catalog';
export type SurfaceTone = RuntimeOptions['game']['surfaceTone'];

/** Rubber on pale pavement; dusty scuff on dark pavement. */
export const skidStyles = {
  light: { ink: '#161c17', alphaScale: 1 },
  dark: { ink: '#a9adb0', alphaScale: 1.7 },
} as const;

export function backgroundIsDark(color: string): boolean {
  const channels = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!channels) return false;
  const [, red, green, blue] = channels.map(Number);
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 < 112;
}
