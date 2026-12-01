import {
  liquidColor,
  liquidConfig,
  liquidResidue,
  type LiquidColor,
  type LiquidKind,
} from '../../liquid/liquid-config';
import { resolveCssColor } from '../../../rendering/scene/css-color';
import type { TirePaintSource } from '../../../rendering/marks/tire-paint';
import type { LiquidElementOptions } from '../../../authoring/config/schema';

export type ElementLiquidSource = {
  kind: LiquidKind;
  color: LiquidColor;
  opacity: number;
  deformation: number;
  distanceM: number;
  paint: TirePaintSource | null;
};

/** Read the authored fill when present; an unstyled element uses its liquid preset. */
export function elementLiquidSource(
  element: Element,
  options: LiquidElementOptions,
): ElementLiquidSource | null {
  const css = getComputedStyle(element);
  if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse')
    return null;
  const kind = options.kind as LiquidKind;
  const material = liquidConfig[kind];
  if (!material) return null;
  let ancestorOpacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const value = Number.parseFloat((node === element ? css : getComputedStyle(node)).opacity);
    ancestorOpacity *= Number.isFinite(value) ? value : 1;
  }
  const override = options.color && options.color !== 'auto' ? options.color : null;
  const svg = typeof SVGGeometryElement !== 'undefined' && element instanceof SVGGeometryElement;
  const parsedColor = override
    ? typeof override === 'string'
      ? resolveCssColor(override)
      : resolveCssColor(`rgb(${override.join(' ')})`)
    : svg || css.backgroundImage === 'none'
      ? resolveCssColor(svg ? css.fill : css.backgroundColor)
      : null;
  const parsed = parsedColor?.alpha ? parsedColor : null;
  const color = parsed
    ? (parsed.color.match(/\d+/g)!.slice(0, 3).map(Number) as unknown as LiquidColor)
    : override && typeof override === 'string'
      ? liquidColor(override)
      : material.color;
  const opacity = Math.max(
    0,
    Math.min(1, (options.opacity ?? 1) * ancestorOpacity * (parsed?.alpha ?? 1)),
  );
  const distanceM = options.distanceM ?? material.treadDistanceM;
  return {
    kind,
    color,
    opacity,
    deformation: options.deformation ?? material.deformation,
    distanceM,
    paint:
      material.family === 'paint'
        ? {
            color: `rgb(${color.join(' ')})`,
            opacity,
            distanceM,
            material: liquidResidue(kind),
          }
        : null,
  };
}
