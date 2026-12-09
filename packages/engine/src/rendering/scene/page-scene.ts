import type { Vec2 } from '../../vehicle/simulation';
import { pageScroll } from './page-scroll';

export type PageRect = { x: number; y: number; width: number; height: number };
export type ViewportRect = { left: number; top: number; width: number; height: number };
export type DocumentProjection = {
  readonly scale: number;
  viewportRectToDocument(rect: ViewportRect, offset?: Vec2): PageRect;
};
const presentation: { owner?: PageScene } = {};

/** DOM measurements and pointer input use document pixels, even while the page is framed. */
export function viewportRectToDocument(
  rect: ViewportRect,
  offset: Vec2 = { x: 0, y: 0 },
  scale = 1,
): PageRect {
  const scroll = pageScroll();
  return {
    x: rect.left / scale + scroll.x + offset.x,
    y: rect.top / scale + scroll.y + offset.y,
    width: rect.width / scale,
    height: rect.height / scale,
  };
}

export const identityDocumentProjection: DocumentProjection = {
  scale: 1,
  viewportRectToDocument,
};

const excluded =
  '[data-jr-overlay],[data-jr-ui],[data-jr-touch-controls],' + '[data-jr-embed],script,style,link';

type PageExtent = { width: number; height: number; pageWidth: number; pageHeight: number };
type PresentedChild = {
  animation: Animation;
  effect: KeyframeEffect;
  origin: string;
  sceneOrigin: string;
  inert: boolean;
};

/** Transform the scene without inherited CSS variables or per-frame style mutations. */
export class PageScene implements DocumentProjection {
  scale = 1;
  private signature = '';
  private occluded = false;
  private children = new Map<HTMLElement, PresentedChild>();

  viewportRectToDocument(rect: ViewportRect, offset: Vec2 = { x: 0, y: 0 }) {
    // Off-page scenery is hidden at its original layout position, not moved to huge
    // coordinates. Physics and authored targets must still measure that original page.
    return viewportRectToDocument(rect, this.occluded ? { x: 0, y: 0 } : offset, this.scale);
  }

  apply(scale: number, scroll: Vec2, extent?: PageExtent) {
    const occluded =
      !!extent &&
      (scroll.x >= extent.pageWidth ||
        scroll.y >= extent.pageHeight ||
        scroll.x + extent.width <= 0 ||
        scroll.y + extent.height <= 0);
    const page = pageScroll();
    const signature = occluded
      ? `hidden:${document.body.children.length}`
      : `${scale}:${scroll.x}:${scroll.y}:${page.x}:${page.y}:${document.body.children.length}`;
    if (signature === this.signature && presentation.owner === this) return;
    if (presentation.owner && presentation.owner !== this) presentation.owner.clear();
    this.signature = signature;
    const selected = new Set<HTMLElement>();
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement) || child.matches(excluded)) continue;
      selected.add(child);
      let state = this.children.get(child);
      if (!state) {
        let x = 0,
          y = 0;
        for (
          let node: HTMLElement | null = child;
          node;
          node = node.offsetParent as HTMLElement | null
        ) {
          x += node.offsetLeft;
          y += node.offsetTop;
        }
        // A paused, filled effect is a presentation value, with no interpolation.
        // Updating it neither inherits through the DOM nor dirties selector bindings.
        const animation = child.animate({}, { duration: 1, fill: 'both' });
        animation.pause();
        animation.currentTime = 1;
        state = {
          animation,
          effect: animation.effect as KeyframeEffect,
          origin: child.style.transformOrigin,
          sceneOrigin: `${-x}px ${-y}px`,
          inert: child.inert,
        };
        this.children.set(child, state);
      }
      const inert = occluded || state.inert;
      if (child.inert !== inert) child.inert = inert;
      const origin = occluded || scale === 1 ? state.origin : state.sceneOrigin;
      if (child.style.transformOrigin !== origin) child.style.transformOrigin = origin;
      state.effect.composite = occluded ? 'replace' : 'add';
      state.effect.setKeyframes(
        occluded
          ? { opacity: 0 }
          : {
              scale: String(scale),
              translate: `${page.x - scroll.x * scale}px ${page.y - scroll.y * scale}px`,
            },
      );
    }
    for (const [child, state] of this.children) {
      if (selected.has(child)) continue;
      this.restore(child, state);
      this.children.delete(child);
    }
    this.occluded = occluded;
    this.scale = occluded ? 1 : scale;
    presentation.owner = this;
  }

  private restore(child: HTMLElement, state: PresentedChild) {
    state.animation.cancel();
    child.style.transformOrigin = state.origin;
    child.inert = state.inert;
    // Chromium can retain additive animation overflow when the host already has
    // a translate. Invalidate that base value once at teardown, preserving its
    // declaration and priority. This never runs on the moving-camera hot path.
    if (getComputedStyle(child).translate !== 'none') {
      const value = child.style.getPropertyValue('translate');
      const priority = child.style.getPropertyPriority('translate');
      child.style.setProperty('translate', 'none', 'important');
      child.getBoundingClientRect();
      if (value) child.style.setProperty('translate', value, priority);
      else child.style.removeProperty('translate');
    }
  }

  clear() {
    for (const [child, state] of this.children) this.restore(child, state);
    this.children.clear();
    this.signature = '';
    this.scale = 1;
    this.occluded = false;
    if (presentation.owner === this) presentation.owner = undefined;
  }
}
