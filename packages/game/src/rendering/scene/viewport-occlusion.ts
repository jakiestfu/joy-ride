const edgeMargin = 8;

/** Find the bottom of fixed or sticky page chrome stacked at the viewport top. */
export function topViewportInset(
  root: Pick<Document, 'elementsFromPoint'>,
  x: number,
  height: number,
): number {
  const maxBottom = height * 0.45;
  let bottom = 0;
  for (let layer = 0; layer < 8; layer++) {
    const y = bottom + 1;
    if (y >= maxBottom) break;
    const visited = new Set<Element>();
    let next = bottom;
    for (const hit of root.elementsFromPoint(x, y)) {
      for (let element: Element | null = hit; element; element = element.parentElement) {
        if (visited.has(element)) continue;
        visited.add(element);
        const style = getComputedStyle(element);
        if (style.position !== 'fixed' && style.position !== 'sticky') continue;
        if (style.visibility === 'hidden' || style.opacity === '0') continue;
        const box = element.getBoundingClientRect();
        if (box.top <= y && box.bottom > y && box.bottom < maxBottom)
          next = Math.max(next, box.bottom);
      }
    }
    if (next <= bottom) break;
    bottom = next;
  }
  return bottom + edgeMargin;
}
