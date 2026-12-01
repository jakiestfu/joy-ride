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

/** One presentation transform for the host document; game UI remains in screen space. */
export class PageScene implements DocumentProjection {
  scale = 1;
  private signature = '';
  private originals = new Map<HTMLElement, { translate: string; scale: string; origin: string }>();

  viewportRectToDocument(rect: ViewportRect, offset: Vec2 = { x: 0, y: 0 }) {
    return viewportRectToDocument(rect, offset, this.scale);
  }

  apply(scale: number, scroll: Vec2) {
    const page = pageScroll();
    const signature = `${scale}:${scroll.x}:${scroll.y}:${page.x}:${page.y}:${document.body.children.length}`;
    if (signature === this.signature && presentation.owner === this) return;
    this.signature = signature;
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement) || child.matches(excluded)) continue;
      if (!this.originals.has(child)) {
        this.originals.set(child, {
          translate: child.style.translate,
          scale: child.style.scale,
          origin: child.style.transformOrigin,
        });
        // All top-level children scale around the same document origin.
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
        child.style.transformOrigin = `${-x}px ${-y}px`;
      }
      child.style.scale = String(scale);
      child.style.translate = `${page.x - scroll.x * scale}px ${page.y - scroll.y * scale}px`;
    }
    this.scale = scale;
    presentation.owner = this;
  }

  clear() {
    for (const [child, original] of this.originals) {
      child.style.translate = original.translate;
      child.style.scale = original.scale;
      child.style.transformOrigin = original.origin;
    }
    this.originals.clear();
    this.signature = '';
    this.scale = 1;
    if (presentation.owner === this) {
      presentation.owner = undefined;
    }
  }
}
