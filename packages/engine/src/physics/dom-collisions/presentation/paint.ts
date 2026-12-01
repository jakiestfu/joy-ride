import { liquidResidue } from '../../liquid/liquid-config';
import type { TirePaintSource } from '../../../rendering/marks/tire-paint';

import { resolveCssColor } from '../../../rendering/scene/css-color';

/** Normalize paint input through the same cached CSS parser as surface appearance. */
export const paintColor = resolveCssColor;

/** Read the authored solid paint color; live pigment is sampled separately from the wet field. */
export function elementTirePaint(element: Element): TirePaintSource | null {
  const css = getComputedStyle(element);
  if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse')
    return null;
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const value = Number.parseFloat((node === element ? css : getComputedStyle(node)).opacity);
    opacity *= Number.isFinite(value) ? value : 1;
  }
  // Splatter exposes the solid color it replaces with transparent procedural artwork.
  const procedural = (element as HTMLElement).style
    ?.getPropertyValue?.('--splatter-background-color')
    ?.trim();
  const svg = typeof SVGGeometryElement !== 'undefined' && element instanceof SVGGeometryElement;
  const color = paintColor(procedural || (svg ? css.fill : css.backgroundColor));
  if (!color || color.alpha <= 0 || opacity <= 0 || (!svg && css.backgroundImage !== 'none'))
    return null;
  return {
    color: color.color,
    opacity: color.alpha * opacity,
    distanceM: 30,
    material: liquidResidue('paint'),
  };
}
