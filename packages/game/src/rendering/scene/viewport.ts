/** Pixel scroll needed to return a point to the safe area inside the viewport. */
export function viewportScrollDelta(
  point: { x: number; y: number },
  size: { width: number; height: number },
  margin: number,
) {
  return {
    x:
      point.x < margin
        ? point.x - margin
        : point.x > size.width - margin
          ? point.x - (size.width - margin)
          : 0,
    y:
      point.y < margin
        ? point.y - margin
        : point.y > size.height - margin
          ? point.y - (size.height - margin)
          : 0,
  };
}
