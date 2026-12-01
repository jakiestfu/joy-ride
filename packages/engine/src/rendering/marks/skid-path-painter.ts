import { clamp, magnitude, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import { skidStyles } from './skid-style';
import type { SkidPath } from './skid-tiles';

export function addSkidTreads(path: SkidPath, from: Vec2, to: Vec2, slip: number) {
  const delta = minus(to, from),
    distance = magnitude(delta);
  if (distance < 1e-5) return;
  const direction = times(delta, 1 / distance);
  const width = path.widthPx;
  const spacing = Math.max(0.055 * (width / path.widthM), width * 0.4);
  let along = path.nextStamp;
  let count = 0;
  while (along <= distance && count++ < 80) {
    const side = v(-direction.y, direction.x);
    const center = plus(
      plus(from, times(direction, along)),
      times(side, (Math.random() - 0.5) * width * 0.04),
    );
    path.stamps.push({
      point: center,
      direction,
      length: spacing * (0.78 + Math.random() * 0.14),
      opacity: clamp(0.57 + slip * 0.26 + (Math.random() - 0.5) * 0.12, 0.3, 1),
      shoulder: (Math.random() - 0.5) * 0.06,
    });
    along += spacing;
  }
  path.nextStamp = Math.max(0, along - distance);
}

export function addContactTreads(path: SkidPath, point: Vec2, direction: Vec2) {
  if (path.contactStamps >= 48) return;
  const width = path.widthPx;
  const side = v(-direction.y, direction.x);
  for (let i = 0; i < 2; i++)
    path.stamps.push({
      point: plus(
        point,
        plus(
          times(direction, (Math.random() - 0.5) * width * 1.4),
          times(side, (Math.random() - 0.5) * width * 0.2),
        ),
      ),
      direction,
      length: width * (0.3 + Math.random() * 0.18),
      opacity: 0.35 + Math.random() * 0.25,
      shoulder: (Math.random() - 0.5) * 0.06,
    });
  path.contactStamps += 2;
}

function strokeSkid(
  c: CanvasRenderingContext2D,
  points: Vec2[],
  offset: number,
  lineWidth: number,
  alpha: number,
  ink: string,
) {
  if (points.length < 2) return;
  const shifted = points.map((point, index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    const direction = minus(after, before);
    const length = Math.max(1e-5, magnitude(direction));
    return v(point.x - (direction.y / length) * offset, point.y + (direction.x / length) * offset);
  });
  c.beginPath();
  c.moveTo(shifted[0].x, shifted[0].y);
  for (let i = 1; i < shifted.length - 1; i++) {
    const midpoint = times(plus(shifted[i], shifted[i + 1]), 0.5);
    c.quadraticCurveTo(shifted[i].x, shifted[i].y, midpoint.x, midpoint.y);
  }
  c.lineTo(shifted[shifted.length - 1].x, shifted[shifted.length - 1].y);
  c.strokeStyle = ink;
  c.globalAlpha = alpha;
  c.lineWidth = lineWidth;
  c.stroke();
}

type SkidView = {
  pixelSpace: boolean;
  zoom: number;
  width: number;
  height: number;
  screen: (point: Vec2) => Vec2;
};

export function drawSkidPath(
  c: CanvasRenderingContext2D,
  mark: SkidPath,
  screenCoordinates: boolean,
  style: { ink: string; alphaScale: number },
  opacity: number,
  view: SkidView,
) {
  if (mark.road) style = skidStyles.dark;
  const points = screenCoordinates ? mark.points.map(view.screen) : mark.points;
  const width = Math.max(2, (view.pixelSpace ? mark.widthPx : mark.widthM * view.zoom) * 0.72);
  strokeSkid(
    c,
    points,
    0,
    width * 0.92,
    0.075 * mark.opacity * style.alphaScale * opacity,
    style.ink,
  );
  strokeSkid(
    c,
    points,
    -width * 0.29,
    width * 0.22,
    0.17 * mark.opacity * style.alphaScale * opacity,
    style.ink,
  );
  strokeSkid(
    c,
    points,
    width * 0.29,
    width * 0.22,
    0.17 * mark.opacity * style.alphaScale * opacity,
    style.ink,
  );
  c.fillStyle = style.ink;
  for (const stamp of mark.stamps) {
    const point = screenCoordinates ? view.screen(stamp.point) : stamp.point;
    if (
      screenCoordinates &&
      (point.x < -12 || point.x > view.width + 12 || point.y < -12 || point.y > view.height + 12)
    )
      continue;
    const direction = view.pixelSpace ? stamp.direction : v(stamp.direction.x, -stamp.direction.y);
    const length = stamp.length * (view.pixelSpace ? 1 : view.zoom);
    c.save();
    c.translate(point.x, point.y);
    c.rotate(Math.atan2(direction.y, direction.x));
    c.globalAlpha = 0.28 * mark.opacity * stamp.opacity * style.alphaScale * opacity;
    const blockWidth = width * 0.2;
    const blockLength = Math.max(1, length * 0.82);
    const offset = width * (0.29 + stamp.shoulder);
    c.beginPath();
    c.roundRect(
      -blockLength / 2,
      -offset - blockWidth / 2,
      blockLength,
      blockWidth,
      Math.min(0.7, blockWidth * 0.2),
    );
    c.roundRect(
      -blockLength / 2,
      offset - blockWidth / 2,
      blockLength,
      blockWidth,
      Math.min(0.7, blockWidth * 0.2),
    );
    c.fill();
    c.restore();
  }
}
