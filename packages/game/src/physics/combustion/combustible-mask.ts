/** Rasterized footprint used by object fire, embers, and the one-shot blast. */
export type CombustibleMask = {
  alpha: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
};

const textTags = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'SPAN', 'STRONG', 'EM', 'A']);

export function combustibleMask(
  element: HTMLElement,
  width: number,
  height: number,
): CombustibleMask {
  const pixelWidth = Math.max(1, Math.min(1024, Math.ceil(width * 2)));
  const pixelHeight = Math.max(1, Math.min(1024, Math.ceil(height * 2)));
  const solid = () => ({
    alpha: new Uint8Array(pixelWidth * pixelHeight).fill(255),
    pixelWidth,
    pixelHeight,
  });
  if (
    typeof getComputedStyle !== 'function' ||
    !textTags.has(element.tagName) ||
    !element.textContent?.trim()
  )
    return solid();
  const style = getComputedStyle(element);
  const background = style.backgroundColor;
  if (
    background &&
    background !== 'transparent' &&
    background !== 'rgba(0, 0, 0, 0)' &&
    background !== 'rgb(0 0 0 / 0)'
  )
    return solid();
  const canvas = element.ownerDocument.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  if (!context) return solid();
  const bounds = element.getBoundingClientRect();
  const scaleX = pixelWidth / Math.max(1, width);
  const scaleY = pixelHeight / Math.max(1, height);
  context.textBaseline = 'alphabetic';
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent) {
      const parent = node.parentElement ?? element;
      const textStyle = getComputedStyle(parent);
      const fontSize = parseFloat(textStyle.fontSize) || 16;
      const lineHeight = parseFloat(textStyle.lineHeight) || fontSize * 1.2;
      context.font =
        textStyle.font || `${textStyle.fontWeight} ${fontSize}px ${textStyle.fontFamily}`;
      for (let index = 0; index < node.textContent.length; index++) {
        const character = node.textContent[index];
        if (!character.trim()) continue;
        const range = element.ownerDocument.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const glyph = range.getBoundingClientRect();
        if (glyph.width <= 0 || glyph.height <= 0) continue;
        const descent = fontSize * 0.22 + Math.max(0, lineHeight - fontSize) * 0.5;
        context.save();
        context.scale(scaleX, scaleY);
        context.fillText(
          textStyle.textTransform === 'uppercase' ? character.toUpperCase() : character,
          glyph.left - bounds.left,
          glyph.bottom - bounds.top - descent,
        );
        context.restore();
      }
    } else for (const child of node.childNodes) visit(child);
  };
  visit(element);
  const rgba = context.getImageData(0, 0, pixelWidth, pixelHeight).data;
  const alpha = new Uint8Array(pixelWidth * pixelHeight);
  let filled = 0;
  for (let index = 0; index < alpha.length; index++) {
    alpha[index] = rgba[index * 4 + 3];
    if (alpha[index] > 32) filled++;
  }
  return filled ? { alpha, pixelWidth, pixelHeight } : solid();
}
