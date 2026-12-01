/** A small shared stack above ordinary page content and below host menus and dialogs. */
export const overlayLayers = {
  world: 1,
  foreground: 2,
  backdrop: 3,
  controls: 4,
  dialogBackdrop: 20,
  dialog: 21,
} as const;

export type OverlayLayer = keyof typeof overlayLayers;

/** Set --joy-ride-z-index on :root to move the entire stack together. */
export function overlayZIndex(layer: OverlayLayer) {
  return `calc(var(--joy-ride-z-index, ${overlayLayers.world}) + ${overlayLayers[layer] - overlayLayers.world})`;
}

export const defaultForegroundSelector = '[data-jr-foreground]';

type Original = {
  position: string;
  positionPriority: string;
  zIndex: string;
  zIndexPriority: string;
  ui: string | null;
  positioned: boolean;
  users: number;
};
const foregroundStyles = new WeakMap<HTMLElement, Original>();

/**
 * Promote positioned page UI without moving it or replacing its event handlers.
 * Put selected elements outside lower stacking contexts (e.g. portal a React navbar to body).
 * Only selected nodes are measured; no full-page z-index scan runs on animation frames.
 */
export function installPageLayers(foregroundSelector = defaultForegroundSelector) {
  const originals = new Map<HTMLElement, Original>();
  let disposed = false;
  let pending = false;
  const restore = (element: HTMLElement, original: Original) => {
    if (--original.users > 0) return;
    foregroundStyles.delete(element);
    const style = element.style;
    if (style.zIndex === overlayZIndex('foreground'))
      if (original.zIndex) style.setProperty('z-index', original.zIndex, original.zIndexPriority);
      else style.removeProperty('z-index');
    if (original.positioned && style.position === 'relative' && !original.position)
      style.removeProperty('position');
    else if (original.positioned && style.position === 'relative' && original.position === 'static')
      style.setProperty('position', original.position, original.positionPriority);
    if (element.getAttribute('data-jr-ui') === '')
      if (original.ui === null) element.removeAttribute('data-jr-ui');
      else element.setAttribute('data-jr-ui', original.ui);
  };
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (!disposed) refresh();
    });
  });
  const refresh = () => {
    if (disposed) return;
    // Resolve before changing anything: an invalid selector cannot leave partial styling behind.
    const selected = new Set(
      foregroundSelector
        ? [...document.querySelectorAll(foregroundSelector)].filter(
            (node): node is HTMLElement =>
              node instanceof HTMLElement &&
              node !== document.body &&
              node !== document.documentElement,
          )
        : [],
    );
    observer.disconnect();
    for (const [element, original] of originals)
      if (!selected.has(element)) {
        restore(element, original);
        originals.delete(element);
      }
    for (const element of selected) {
      const style = element.style;
      if (!originals.has(element)) {
        let original = foregroundStyles.get(element);
        if (original) original.users++;
        else {
          original = {
            position: style.position,
            positionPriority: style.getPropertyPriority('position'),
            zIndex: style.zIndex,
            zIndexPriority: style.getPropertyPriority('z-index'),
            ui: element.getAttribute('data-jr-ui'),
            positioned: false,
            users: 1,
          };
          foregroundStyles.set(element, original);
        }
        originals.set(element, original);
      }
      const computed = getComputedStyle(element);
      if (computed.position === 'static') {
        style.setProperty('position', 'relative', 'important');
        originals.get(element)!.positioned = true;
      }
      if (!computed.zIndex || computed.zIndex === 'auto')
        style.setProperty('z-index', overlayZIndex('foreground'), 'important');
      element.setAttribute('data-jr-ui', '');
    }
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'class',
        'id',
        'data-jr-foreground',
        ...[...foregroundSelector.matchAll(/\[([\w-]+)/g)].map((match) => match[1]),
      ],
    });
  };
  refresh();
  return {
    refresh,
    dispose() {
      disposed = true;
      observer.disconnect();
      for (const [element, original] of originals) restore(element, original);
      originals.clear();
    },
  };
}
