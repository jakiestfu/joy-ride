const leases = new WeakMap<HTMLElement, { count: number; restore(): void }>();
const properties = [
  'transition',
  'transition-property',
  'transition-duration',
  'transition-timing-function',
  'transition-delay',
  'transition-behavior',
];

/** Shared ownership between selector discovery and the lazy wet-paint presentation. */
export function suppressPaintTransitions(element: HTMLElement) {
  let lease = leases.get(element);
  if (!lease) {
    const original = properties.map((key) => ({
      key,
      value: element.style.getPropertyValue(key),
      priority: element.style.getPropertyPriority(key),
    }));
    element.style.setProperty('transition', 'none', 'important');
    lease = {
      count: 0,
      restore() {
        for (const { key, value, priority } of original) {
          if (value) element.style.setProperty(key, value, priority);
          else element.style.removeProperty(key);
        }
      },
    };
    leases.set(element, lease);
  }
  lease.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--lease.count === 0) {
      lease.restore();
      leases.delete(element);
    }
  };
}
