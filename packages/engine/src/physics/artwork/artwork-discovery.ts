import { v } from '../../vehicle/simulation';
import type { Glyph, TextRun } from './artwork-types';

function artworkWrapper(): HTMLSpanElement {
  const wrapper = document.createElement('span');
  wrapper.dataset.jrTextRun = '';
  wrapper.style.display = 'contents';
  return wrapper;
}

function artworkGlyph(character: string, range: Range): Glyph {
  return {
    character,
    range,
    base: { x: 0, y: 0, width: 0, height: 0 },
    ink: { x: 0, y: 0, width: 0, height: 0 },
    offset: v(),
    velocity: v(),
    angle: 0,
    spin: 0,
    detached: false,
    impactCooldown: 0,
  };
}

/** Release only presentation owned by this discovery pass; source DOM remains intact. */
export function restoreArtwork(run: TextRun): void {
  if (run.graphic && run.graphic.style.opacity === '0')
    run.graphic.style.opacity = run.graphicOpacity ?? '';
  if (run.wrapper.isConnected) run.wrapper.replaceWith(run.original);
  for (const glyph of run.glyphs) glyph.range.detach();
}

/** Reattach captured source nodes and rebuild live ranges invalidated by DOM removal. */
export function restoreCapturedArtwork(run: TextRun): void {
  if (!run.wrapper.isConnected && run.original.isConnected) run.original.replaceWith(run.wrapper);
  if (run.original.parentNode !== run.wrapper) run.wrapper.append(run.original);
  if (run.graphic) {
    run.graphic.style.opacity = '0';
    for (const glyph of run.glyphs) {
      const range = document.createRange();
      range.selectNode(run.original);
      glyph.range = range;
    }
  } else if (typeof Text !== 'undefined' && run.original instanceof Text) {
    run.original.data = run.source;
    let glyphIndex = 0;
    for (const { segment, index } of new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    }).segment(run.source)) {
      if (/^\s+$/u.test(segment)) continue;
      const glyph = run.glyphs[glyphIndex++];
      if (!glyph) break;
      const range = document.createRange();
      range.setStart(run.original, index);
      range.setEnd(run.original, index + segment.length);
      glyph.range = range;
    }
  }
}

export function discoverTextArtwork(
  roots: { pushable: readonly Element[]; artwork: readonly Element[]; hud: ReadonlySet<Element> },
  measureCanvas: HTMLCanvasElement,
): TextRun[] {
  const runs: TextRun[] = [];
  const nodes = new Map<Text, { kind: 'pushable' | 'destructible'; root: Element }>();
  // Destructible wins if selectors overlap, so one text node is wrapped once.
  const hudRoots = roots.hud;
  const hudOwns = (target: Element) => {
    for (let ancestor: Element | null = target; ancestor; ancestor = ancestor.parentElement)
      if (hudRoots.has(ancestor)) return true;
    return false;
  };
  for (const [selector, kind] of [
    ['pushable', 'pushable'],
    ['artwork', 'destructible'],
  ] as const) {
    for (const root of roots[selector]) {
      if (root.closest('[data-jr-embed]')) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const parent = node.parentElement;
        if (
          !parent ||
          hudOwns(parent) ||
          !node.data.trim() ||
          !parent.getClientRects().length ||
          parent.closest(
            '[data-jr-embed],[data-jr-text-run],script,style,textarea,select,[contenteditable="true"]',
          )
        )
          continue;
        nodes.set(node, { kind, root });
      }
    }
  }
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const [node, { kind, root }] of nodes) {
    if (!node.isConnected) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    const style = getComputedStyle(parent);
    const font =
      style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const canvas = measureCanvas.getContext('2d');
    if (canvas) canvas.font = font;
    const metrics = canvas?.measureText('M');
    const baseline =
      ((metrics?.actualBoundingBoxAscent ?? parseFloat(style.fontSize) * 0.8) -
        (metrics?.actualBoundingBoxDescent ?? parseFloat(style.fontSize) * 0.2)) /
      2;
    const wrapper = artworkWrapper();
    node.replaceWith(wrapper);
    wrapper.append(node);
    const glyphs: Glyph[] = [];
    for (const { segment, index } of segmenter.segment(node.data)) {
      if (/^\s+$/u.test(segment)) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const character =
        style.textTransform === 'uppercase'
          ? segment.toLocaleUpperCase()
          : style.textTransform === 'lowercase'
            ? segment.toLocaleLowerCase()
            : segment;
      glyphs.push(artworkGlyph(character, range));
    }
    runs.push({
      wrapper,
      original: node,
      source: node.data,
      glyphs,
      font,
      color: style.color,
      baseline,
      letterSpacing: style.letterSpacing,
      canvasText: false,
      kind,
      root,
    });
  }
  return runs;
}

const waitingImages = new WeakMap<HTMLImageElement, { onReady: () => void }>();

export function discoverGraphicArtwork(
  roots: readonly Element[],
  onImageReady: () => void = () => {},
): TextRun[] {
  const runs: TextRun[] = [];
  if (typeof SVGSVGElement === 'undefined' && typeof HTMLImageElement === 'undefined') return runs;
  for (const root of roots) {
    const graphics = [
      ...(typeof SVGSVGElement !== 'undefined' && root instanceof SVGSVGElement ? [root] : []),
      ...(typeof HTMLImageElement !== 'undefined' && root instanceof HTMLImageElement
        ? [root]
        : []),
      ...root.querySelectorAll<SVGSVGElement | HTMLImageElement>('svg,img'),
    ];
    for (const graphic of graphics) {
      const svg = typeof SVGSVGElement !== 'undefined' && graphic instanceof SVGSVGElement;
      const image = typeof HTMLImageElement !== 'undefined' && graphic instanceof HTMLImageElement;
      if (image && !graphic.complete) {
        const waiting = waitingImages.get(graphic);
        if (waiting) waiting.onReady = onImageReady;
        else {
          waitingImages.set(graphic, { onReady: onImageReady });
          graphic.addEventListener(
            'load',
            () => {
              waitingImages.get(graphic)?.onReady();
              waitingImages.delete(graphic);
            },
            { once: true },
          );
        }
      }
      if (
        graphic.closest('[data-jr-text-run],[data-jr-embed]') ||
        (svg && !graphic.querySelector('path[d]')) ||
        (image && (!graphic.complete || !graphic.naturalWidth))
      )
        continue;
      const style = getComputedStyle(graphic);
      const wrapper = artworkWrapper();
      const graphicOpacity = graphic.style.opacity;
      graphic.style.opacity = '0';
      graphic.replaceWith(wrapper);
      wrapper.append(graphic);
      const range = document.createRange();
      range.selectNode(graphic);
      runs.push({
        wrapper,
        original: graphic,
        graphic,
        graphicOpacity,
        source: '',
        kind: 'destructible',
        root,
        font: style.font,
        color: style.color,
        baseline: 0,
        letterSpacing: '0px',
        glyphs: [artworkGlyph('', range)],
      });
    }
  }
  return runs;
}
