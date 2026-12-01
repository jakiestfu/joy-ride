type ViewBox = { x: number; y: number; width: number; height: number };
/** Match SVG preserveAspectRatio (default xMidYMid meet) when rasterizing into a canvas. */
export function svgViewportTransform(
  box: ViewBox,
  width: number,
  height: number,
  aspect: { align: number; meetOrSlice: number } = { align: 6, meetOrSlice: 1 },
) {
  const scaleX = width / box.width,
    scaleY = height / box.height;
  if (aspect.align === 1) return { scaleX, scaleY, x: -box.x * scaleX, y: -box.y * scaleY };
  const align = aspect.align >= 2 && aspect.align <= 10 ? aspect.align - 2 : 4;
  const scale = aspect.meetOrSlice === 2 ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
  return {
    scaleX: scale,
    scaleY: scale,
    x: (width - box.width * scale) * ((align % 3) / 2) - box.x * scale,
    y: (height - box.height * scale) * (Math.floor(align / 3) / 2) - box.y * scale,
  };
}
