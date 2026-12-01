import { plus, minus, rotate, times, v, type Vec2 } from '../../vehicle/simulation';

export type CameraFrame = { x: number; y: number; width: number; height: number };
/** Physical screen anchor; a host can keep the vehicle clear of HUD controls. */
export function vehicleCameraAnchor(width: number, height: number, frame: CameraFrame | null) {
  return frame
    ? v(frame.x + frame.width / 2, frame.y + frame.height / 2)
    : v(width / 2, height / 2);
}
/** A fixed square covers every rotation, without resizing GPU fields as the car turns. */
export function vehicleCameraExtent(width: number, height: number, frame: CameraFrame | null) {
  const p = vehicleCameraAnchor(width, height, frame);
  return Math.ceil(2 * Math.hypot(Math.max(p.x, width - p.x), Math.max(p.y, height - p.y)));
}
export function vehicleCameraPoint(point: Vec2, center: Vec2, anchor: Vec2, rotation: number) {
  return plus(anchor, rotate(minus(point, center), rotation));
}
export function vehicleCameraInverse(point: Vec2, center: Vec2, anchor: Vec2, rotation: number) {
  return plus(center, rotate(minus(point, anchor), -rotation));
}
export function vehicleCameraCenter(width: number, height: number, scale: number) {
  return times(v(width, height), scale / 2);
}

/** Frame-rate-independent damping along the shortest angular arc. */
export function dampCameraAngle(
  current: number,
  target: number,
  seconds: number,
  smoothing: number,
) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (smoothing <= 0 ? 1 : 1 - Math.exp(-Math.max(0, seconds) / smoothing));
}
