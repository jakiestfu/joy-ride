export type MarkerPoint = { x: number; y: number };
export type MarkerViewport = { width: number; height: number };

const vehicleMarkerSize = { width: 56, height: 56 };
const edgeMargin = 8;
const pointerLength = 10;
const pointerHalfWidth = 6;

/** Place a marker on the viewport edge and point from its center toward the vehicle. */
export function vehicleMarkerLayout(
  position: MarkerPoint,
  viewport: MarkerViewport,
  topInset = edgeMargin,
) {
  const { width, height } = vehicleMarkerSize;
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const dx = position.x - viewport.width / 2;
  const dy = position.y - viewport.height / 2;
  const length = Math.hypot(dx, dy) || 1;
  const direction = { x: dx / length, y: dy / length };
  const availableX = Math.max(0, viewport.width / 2 - halfWidth - pointerLength - edgeMargin);
  const availableY = Math.max(
    0,
    viewport.height / 2 - halfHeight - pointerLength - (dy < 0 ? topInset : edgeMargin),
  );
  const scale = Math.min(
    Math.abs(dx) ? availableX / Math.abs(dx) : Infinity,
    Math.abs(dy) ? availableY / Math.abs(dy) : Infinity,
  );
  const center = {
    x: viewport.width / 2 + dx * (Number.isFinite(scale) ? scale : 0),
    y: viewport.height / 2 + dy * (Number.isFinite(scale) ? scale : 0),
  };
  const edge = {
    x: direction.x * halfWidth,
    y: direction.y * halfHeight,
  };
  const tip = {
    x: edge.x + direction.x * pointerLength,
    y: edge.y + direction.y * pointerLength,
  };
  const baseRadius = Math.sqrt((width / 2) ** 2 - pointerHalfWidth ** 2);
  const base = { x: direction.x * baseRadius, y: direction.y * baseRadius };
  const left = {
    x: base.x - direction.y * pointerHalfWidth,
    y: base.y + direction.x * pointerHalfWidth,
  };
  const right = {
    x: base.x + direction.y * pointerHalfWidth,
    y: base.y - direction.x * pointerHalfWidth,
  };
  return { center, direction, edge, tip, left, right, width, height };
}
