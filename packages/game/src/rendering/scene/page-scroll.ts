import type { Vec2 } from '../../vehicle/simulation';

let snapshot: Vec2 | null = null;
const invalidate = () => {
  if (!snapshot) return;
  snapshot = null;
  window.removeEventListener('scroll', invalidate);
};

/** Reading `window.scrollX/Y` runs a style and layout check, and a forced layout when
 * the page is dirty. Coordinate conversions run hundreds of times per frame, so they
 * share one snapshot. Browsers deliver scroll events before animation callbacks; the
 * game loop also refreshes at each frame, and camera scroll writes refresh at once. */
export function pageScroll(): Readonly<Vec2> {
  if (snapshot) return snapshot;
  const current = { x: window.scrollX, y: window.scrollY };
  // Without scroll events a snapshot could not be invalidated; read live instead.
  if (typeof window.addEventListener !== 'function') return current;
  // Listen only while a snapshot is held, so disposed sessions leave no listener.
  window.addEventListener('scroll', invalidate, { passive: true });
  return (snapshot = current);
}

export const invalidatePageScroll = invalidate;
