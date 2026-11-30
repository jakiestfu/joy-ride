const edge = 14;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** A compact screen-space pause menu; drag offsets never take it out of reach. */
export function placeVehicleModal(
  viewport: { width: number; height: number },
  size = { width: 480, height: 560 },
  offset = { x: 0, y: 0 },
) {
  const inset = Math.min(edge, viewport.width / 2, viewport.height / 2);
  const width = Math.min(size.width, Math.max(0, viewport.width - inset * 2));
  const height = Math.min(size.height, Math.max(0, viewport.height - inset * 2));
  return {
    width,
    height,
    left: clamp((viewport.width - width) / 2 + offset.x, inset, viewport.width - inset - width),
    top: clamp((viewport.height - height) / 2 + offset.y, inset, viewport.height - inset - height),
  };
}
