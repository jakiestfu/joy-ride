import { elementLiquidSource, type ElementLiquidSource } from './liquid';
import type { LiquidElementOptions } from '../../../authoring/config/schema';
import { overlayZIndex } from '../../../rendering/scene/page-layers';
import { elementTirePaint } from '../presentation/paint';

const htmlHiddenProperties = [
  'background-color',
  'background-image',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
] as const;
const svgHiddenProperties = ['fill'] as const;
const hiddenValue = (property: string) =>
  property === 'background-image' ? 'none' : 'transparent';

type SvgHostStyle = {
  users: number;
  position: string;
  positionPriority: string;
  zIndex: string;
  zIndexPriority: string;
  positioned: boolean;
};
const svgHosts = new WeakMap<SVGSVGElement, SvgHostStyle>();

function promoteSvgHost(svg: SVGSVGElement) {
  const existing = svgHosts.get(svg);
  if (existing) {
    existing.users++;
    return;
  }
  const style = svg.style;
  const original: SvgHostStyle = {
    users: 1,
    position: style.getPropertyValue('position'),
    positionPriority: style.getPropertyPriority('position'),
    zIndex: style.getPropertyValue('z-index'),
    zIndexPriority: style.getPropertyPriority('z-index'),
    positioned: getComputedStyle(svg).position === 'static',
  };
  svgHosts.set(svg, original);
  if (original.positioned) style.setProperty('position', 'relative', 'important');
  // The SVG's native pattern and stroke layers keep their original paint order.
  style.setProperty('z-index', overlayZIndex('foreground'), 'important');
}

function restoreSvgHost(svg: SVGSVGElement) {
  const original = svgHosts.get(svg);
  if (!original || --original.users) return;
  svgHosts.delete(svg);
  const style = svg.style;
  if (style.getPropertyValue('z-index') === overlayZIndex('foreground')) {
    if (original.zIndex) style.setProperty('z-index', original.zIndex, original.zIndexPriority);
    else style.removeProperty('z-index');
  }
  if (original.positioned && style.getPropertyValue('position') === 'relative') {
    if (original.position)
      style.setProperty('position', original.position, original.positionPriority);
    else style.removeProperty('position');
  }
}

/** Keep content and layout native while one ground-liquid field replaces the authored fill. */
export class DomLiquidBacking {
  private authored = new Map<string, { value: string; priority: string }>();
  private sourceCache: { signature: string; value: ElementLiquidSource | null } | null = null;
  private paintCache: { signature: string; value: ReturnType<typeof elementTirePaint> } | null =
    null;
  private position: { value: string; priority: string } | null = null;
  private zIndex: { value: string; priority: string } | null = null;
  private positioned = false;
  private svgHost: SVGSVGElement | null = null;
  private hiddenProperties: readonly string[];

  constructor(readonly element: HTMLElement | SVGGeometryElement) {
    const svg = typeof SVGGeometryElement !== 'undefined' && element instanceof SVGGeometryElement;
    this.hiddenProperties = svg ? svgHiddenProperties : htmlHiddenProperties;
    if (svg) {
      this.svgHost = element.ownerSVGElement;
      if (this.svgHost) promoteSvgHost(this.svgHost);
    } else {
      this.position = {
        value: element.style.getPropertyValue('position'),
        priority: element.style.getPropertyPriority('position'),
      };
      this.zIndex = {
        value: element.style.getPropertyValue('z-index'),
        priority: element.style.getPropertyPriority('z-index'),
      };
      this.positioned = getComputedStyle(element).position === 'static';
      if (this.positioned) element.style.setProperty('position', 'relative', 'important');
      // Keep native HTML text and controls above the liquid canvas.
      element.style.setProperty('z-index', overlayZIndex('foreground'), 'important');
    }
    for (const property of this.hiddenProperties)
      this.authored.set(property, {
        value: element.style.getPropertyValue(property),
        priority: element.style.getPropertyPriority(property),
      });
    this.hide();
  }

  private hide() {
    for (const property of this.hiddenProperties)
      this.element.style.setProperty(property, hiddenValue(property), 'important');
  }

  readSource(options: LiquidElementOptions): ElementLiquidSource | null {
    const signature = `${this.styleSignature()}|${JSON.stringify(options)}`;
    if (this.sourceCache?.signature === signature) return this.sourceCache.value;
    const value = this.withSource(() => elementLiquidSource(this.element, options));
    this.sourceCache = { signature: `${this.styleSignature()}|${JSON.stringify(options)}`, value };
    return value;
  }

  readPaintSource() {
    const signature = this.styleSignature();
    if (this.paintCache?.signature === signature) return this.paintCache.value;
    const value = this.withSource(() => elementTirePaint(this.element));
    this.paintCache = { signature: this.styleSignature(), value };
    return value;
  }

  private styleSignature() {
    let signature = '';
    for (let node: Element | null = this.element; node; node = node.parentElement)
      signature += `${node.getAttribute('class')}|${node.getAttribute('style')}|${node.getAttribute('fill')}|`;
    return signature;
  }

  private withSource<T>(read: () => T): T {
    for (const property of this.hiddenProperties) {
      const saved = this.authored.get(property)!;
      const value = this.element.style.getPropertyValue(property);
      if (value !== hiddenValue(property)) {
        saved.value = value;
        saved.priority = this.element.style.getPropertyPriority(property);
      }
      if (saved.value) this.element.style.setProperty(property, saved.value, saved.priority);
      else this.element.style.removeProperty(property);
    }
    try {
      return read();
    } finally {
      this.hide();
    }
  }

  dispose() {
    if (this.svgHost) restoreSvgHost(this.svgHost);
    if (!(
      typeof SVGGeometryElement !== 'undefined' && this.element instanceof SVGGeometryElement
    )) {
      if (this.element.style.getPropertyValue('z-index') === overlayZIndex('foreground'))
        if (this.zIndex?.value)
          this.element.style.setProperty('z-index', this.zIndex.value, this.zIndex.priority);
        else this.element.style.removeProperty('z-index');
      if (this.positioned && this.element.style.getPropertyValue('position') === 'relative')
        if (this.position?.value)
          this.element.style.setProperty('position', this.position.value, this.position.priority);
        else this.element.style.removeProperty('position');
    }
    for (const property of this.hiddenProperties) {
      const saved = this.authored.get(property)!;
      if (this.element.style.getPropertyValue(property) !== hiddenValue(property)) continue;
      if (saved.value) this.element.style.setProperty(property, saved.value, saved.priority);
      else this.element.style.removeProperty(property);
    }
  }
}
