import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { isEditableTarget } from '@joy-ride/engine/input';
import { syncShadowTheme } from '../ui/sync-shadow-theme';
import type { DialogThemeMode } from '../ui/sync-shadow-theme';
import { placeVehicleModal } from './placement';

export function useDialogSurface({
  styles,
  focusScope,
  theme = 'auto',
  size,
  onEscape,
  onReset,
  shortcutsEnabled,
}: {
  styles: string;
  focusScope?: string;
  theme?: DialogThemeMode;
  size: { width: number; height: number };
  onEscape: () => void;
  onReset: () => void;
  shortcutsEnabled: boolean;
}) {
  const initialStyles = useRef(styles);
  const [portalRoot, setPortalRoot] = useState<ShadowRoot | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight),
  }));
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    offset: { x: number; y: number };
  } | null>(null);

  useLayoutEffect(() => {
    const host = document.createElement('div');
    host.dataset.jrUi = '';
    host.dataset.jrPopoverHost = '';
    if (focusScope) host.dataset.jrFocusScope = focusScope;
    host.style.cssText = `position:fixed;inset:0;z-index:${overlayZIndex('dialog')};pointer-events:none`;
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.dataset.jrDialogStyles = '';
    style.textContent = initialStyles.current;
    shadow.append(style);
    const stopThemeSync = syncShadowTheme(host, theme);
    document.body.append(host);
    setPortalRoot(shadow);
    return () => {
      stopThemeSync();
      host.remove();
    };
  }, [theme, focusScope]);
  useLayoutEffect(() => {
    const style = portalRoot?.querySelector<HTMLStyleElement>('style');
    if (style) style.textContent = styles;
  }, [portalRoot, styles]);
  useEffect(() => {
    const update = () =>
      setViewport({
        width: window.innerWidth,
        height: Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight),
      });
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
        return;
      }
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event))
        return;
      if (!shortcutsEnabled) return;
      if (event.code === 'KeyC') {
        event.preventDefault();
        event.stopPropagation();
        onReset();
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      document.removeEventListener('keydown', shortcut);
    };
  }, [onEscape, onReset, shortcutsEnabled]);

  useEffect(() => {
    if (!portalRoot) return;
    let previous = document.activeElement;
    while (previous?.shadowRoot?.activeElement) previous = previous.shadowRoot.activeElement;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    const gutter = root.style.scrollbarGutter;
    if (getComputedStyle(root).scrollbarGutter === 'auto') root.style.scrollbarGutter = 'stable';
    root.style.overflow = 'hidden';
    const focus = requestAnimationFrame(() => dialogRef.current?.focus({ preventScroll: true }));
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
      const targets = [
        ...portalRoot.querySelectorAll<HTMLElement>(
          'button,a[href],input,select,textarea,[tabindex]',
        ),
      ].filter(
        (node) =>
          node.tabIndex >= 0 &&
          !node.matches(':disabled,[aria-hidden="true"]') &&
          node.getClientRects().length &&
          getComputedStyle(node).visibility !== 'hidden',
      );
      let active = portalRoot.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      if (!targets.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      if (
        !active ||
        !portalRoot.contains(active) ||
        active === dialogRef.current ||
        (event.shiftKey ? active === targets[0] : active === targets.at(-1))
      ) {
        event.preventDefault();
        (event.shiftKey ? targets.at(-1) : targets[0])?.focus();
      }
    };
    document.addEventListener('keydown', trap, true);
    return () => {
      cancelAnimationFrame(focus);
      document.removeEventListener('keydown', trap, true);
      root.style.overflow = overflow;
      root.style.scrollbarGutter = gutter;
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, [portalRoot]);

  const placement = placeVehicleModal(viewport, size, dragOffset);
  const headerProps: HTMLAttributes<HTMLElement> = {
    onPointerDown: (event) => {
      if (
        event.button !== 0 ||
        (event.target instanceof Element &&
          event.target.closest('button,a,input,select,textarea,[role="button"]'))
      )
        return;
      event.preventDefault();
      drag.current = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        offset: {
          x: placement.left - (viewport.width - placement.width) / 2,
          y: placement.top - (viewport.height - placement.height) / 2,
        },
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    },
    onPointerMove: (event) => {
      const start = drag.current;
      if (!start || start.pointer !== event.pointerId) return;
      setDragOffset({
        x: start.offset.x + event.clientX - start.x,
        y: start.offset.y + event.clientY - start.y,
      });
    },
    onPointerUp: (event) => {
      if (drag.current?.pointer !== event.pointerId) return;
      drag.current = null;
      setDragging(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onLostPointerCapture: () => {
      drag.current = null;
      setDragging(false);
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return;
      const step = event.shiftKey ? 20 : 8;
      const deltas: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      if (event.key !== 'Home' && !deltas[event.key]) return;
      event.preventDefault();
      event.stopPropagation();
      const [x, y] = deltas[event.key] ?? [0, 0];
      setDragOffset(
        event.key === 'Home'
          ? { x: 0, y: 0 }
          : {
              x: placement.left - (viewport.width - placement.width) / 2 + x,
              y: placement.top - (viewport.height - placement.height) / 2 + y,
            },
      );
    },
  };
  return { portalRoot, dialogRef, placement, dragging, headerProps };
}
