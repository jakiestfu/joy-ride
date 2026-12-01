import {
  identityDocumentProjection,
  type DocumentProjection,
} from '../../rendering/scene/page-scene';
import type { Vec2 } from '../../vehicle/simulation';
import type { ObjectSpec } from '../../authoring/config/contracts';
import type { Rect, TextRun, TextFragment } from './artwork-types';
import { glyphFragments, measureFragments } from './artwork-fragments';
import { recordDriveCount } from '../../rendering/performance';

type RunLayout = { rect: Rect; signature: string };

/** Owns DOM layout/font reads and cache invalidation, independently of damage and contacts. */
export class ArtworkLayout {
  readonly canvas = document.createElement('canvas');
  private layouts = new WeakMap<TextRun, RunLayout>();
  private geometryRevision = 0;
  private readonly fontSource = document.fonts;
  private readonly fontMetrics = new Map<string, TextMetrics>();
  private readonly fontsChanged = () => {
    this.fontMetrics.clear();
    this.invalidate();
    this.onInvalidate();
  };
  constructor(
    private readonly onInvalidate: () => void,
    private readonly projection: DocumentProjection = identityDocumentProjection,
  ) {
    this.fontSource?.addEventListener('loadingdone', this.fontsChanged);
    this.fontSource?.addEventListener('loadingerror', this.fontsChanged);
  }
  private rectInDocument(element: Element, offset: Vec2): Rect {
    return this.projection.viewportRectToDocument(element.getBoundingClientRect(), offset);
  }
  invalidate() {
    this.geometryRevision++;
  }
  clear() {
    this.layouts = new WeakMap();
    this.fontMetrics.clear();
    this.invalidate();
  }
  bounds(run: TextRun) {
    return this.layouts.get(run)?.rect;
  }
  dispose() {
    this.fontSource?.removeEventListener('loadingdone', this.fontsChanged);
    this.fontSource?.removeEventListener('loadingerror', this.fontsChanged);
    this.clear();
  }

  measure(
    runs: readonly TextRun[],
    offset: Vec2,
    readSpec: (element?: Element) => ObjectSpec | undefined,
    stopBurning: (piece: TextFragment) => void,
  ) {
    const canvas = this.canvas.getContext('2d');
    const transforms = new Map<Element, string>();
    const transformSignature = (element: Element | null, known?: CSSStyleDeclaration): string => {
      if (!element) return '';
      const previous = transforms.get(element);
      if (previous !== undefined) return previous;
      const style = known ?? getComputedStyle(element);
      const signature = [
        transformSignature(element.parentElement),
        style.transform,
        style.rotate,
        style.scale,
        style.zoom,
      ].join('|');
      transforms.set(element, signature);
      return signature;
    };
    const metricsFor = (font: string, character: string) => {
      const key = `${font}:${character}`;
      let metrics = this.fontMetrics.get(key);
      if (!metrics && canvas) {
        canvas.font = font;
        metrics = canvas.measureText(character);
        if (this.fontMetrics.size >= 4096) this.fontMetrics.clear();
        this.fontMetrics.set(key, metrics);
      }
      return metrics;
    };
    for (const run of runs) {
      const parent = run.wrapper.parentElement ?? run.wrapper;
      const style = getComputedStyle(parent);
      const previousColor = run.color;
      run.color = style.color || run.color;
      const font = style.font || run.font;
      run.font = font;
      run.letterSpacing = style.letterSpacing;
      const spec = readSpec(run.root);
      for (const glyph of run.glyphs) {
        glyph.root = run.root;
        glyph.breakable = spec ? !!spec.breakable : undefined;
        const wasBurnable = glyph.burnable;
        glyph.burnable = spec ? !!spec.burnable : undefined;
        if (glyph.burnable === false && wasBurnable !== false)
          for (const piece of glyphFragments(glyph)) stopBurning(piece);
      }
      const simple =
        !run.graphic && parent.childNodes?.length === 1 && parent.firstChild === run.wrapper;
      // Text that shares its parent with links or emphasis has no stable parent box.
      // Its own line boxes describe the layout: unchanged sizes and relative positions
      // under the same style mean every glyph moved by one translation.
      const lines = !run.graphic && !simple ? run.wrapper.getClientRects?.() : undefined;
      // Sub-pixel rounding noise in a box size does not move glyphs.
      const size = (value: number) => Math.round(value * 64) / 64;
      let lineSignature = lines?.length === 0 ? 'hidden' : '';
      if (lines?.length)
        for (const line of lines)
          lineSignature += `${size(line.left - lines[0].left)},${size(line.top - lines[0].top)},${size(line.width)},${size(line.height)};`;
      const bounds = simple
        ? this.rectInDocument(parent, offset)
        : lineSignature
          ? this.rectInDocument(run.wrapper, offset)
          : undefined;
      const signature = bounds
        ? [
            this.geometryRevision,
            font,
            style.letterSpacing,
            style.wordSpacing,
            style.lineHeight,
            style.textAlign,
            style.textIndent,
            style.textTransform,
            style.whiteSpace,
            style.writingMode,
            style.direction,
            style.fontFeatureSettings,
            style.transform,
            style.rotate,
            style.scale,
            transformSignature(parent, style),
            document.fonts?.status,
            size(bounds.width),
            size(bounds.height),
            lineSignature,
          ].join('|')
        : '';
      const previous = this.layouts.get(run);
      if (bounds && previous?.signature === signature) {
        const dx = bounds.x - previous.rect.x,
          dy = bounds.y - previous.rect.y;
        previous.rect = bounds;
        if (dx || dy || previousColor !== run.color) {
          for (const glyph of run.glyphs) {
            glyph.base.x += dx;
            glyph.base.y += dy;
            glyph.ink.x += dx;
            glyph.ink.y += dy;
            if (run.kind === 'destructible') measureFragments(run, glyph);
          }
        }
        continue;
      }
      if (bounds) this.layouts.set(run, { rect: bounds, signature });
      else this.layouts.delete(run);
      recordDriveCount('artwork glyph measures', run.glyphs.length);
      const metrics = metricsFor(font, 'M');
      run.baseline =
        ((metrics?.actualBoundingBoxAscent ?? parseFloat(style.fontSize) * 0.8) -
          (metrics?.actualBoundingBoxDescent ?? 0)) /
        2;
      if (canvas) canvas.font = run.font;
      for (const glyph of run.glyphs) {
        if (run.graphic) {
          glyph.base = this.rectInDocument(run.graphic, offset);
          glyph.ink = { ...glyph.base };
          measureFragments(run, glyph);
          continue;
        }
        const rect = glyph.range.getBoundingClientRect();
        glyph.base = this.projection.viewportRectToDocument(rect, offset);
        const metrics = metricsFor(run.font, glyph.character);
        const baseline = glyph.base.y + glyph.base.height / 2 + run.baseline;
        const width =
          (metrics?.actualBoundingBoxLeft ?? 0) +
          (metrics?.actualBoundingBoxRight ?? glyph.base.width);
        const height =
          (metrics?.actualBoundingBoxAscent ?? glyph.base.height) +
          (metrics?.actualBoundingBoxDescent ?? 0);
        glyph.ink =
          width > 0 && height > 0
            ? {
                x: glyph.base.x - (metrics?.actualBoundingBoxLeft ?? 0),
                y: baseline - (metrics?.actualBoundingBoxAscent ?? glyph.base.height),
                width,
                height,
              }
            : { ...glyph.base };
        if (run.kind === 'destructible') measureFragments(run, glyph);
      }
    }
  }
}
