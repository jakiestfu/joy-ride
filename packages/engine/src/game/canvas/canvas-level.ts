import type { Vec2 } from '../../vehicle/simulation';
import {
  liquidConfig,
  type LiquidKind,
  type LiquidColor,
} from '../../physics/liquid/liquid-config';
import { validateObjectSpec, type ObjectSpec } from '../../authoring/config/schema';

export type LevelShape =
  | { type: 'rectangle'; width: number; height: number }
  | { type: 'circle'; radius: number }
  | { type: 'polygon'; vertices: readonly Vec2[] };
/** Metres, X right / Y up, radians counterclockwise. IDs survive edits and saves. */
export type LevelObject = ObjectSpec & {
  surface?: never;
  trigger?: never;
  paint?: never;
  hud?: never;
  pushable?: never;
  crushable?: never;
  object?: never;
  id: string;
  position: Vec2;
  angle?: number;
  shape: LevelShape;
  appearance?: 'barrier' | 'crate' | 'barrel';
  color?: string;
  /** Keep physics active when a host paints this object's appearance in its ground layer. */
  visible?: boolean;
  /** Raised height for ground-light shadows. Zero makes painted graphics lie flat. */
  shadowHeightM?: number;
  /** SVG path artwork fitted to a rectangular object; also supplies its fire silhouette. */
  graphic?: {
    path: string;
    viewBox: readonly [number, number, number, number];
    layers?: readonly { path: string; color: string }[];
  };
};
export type CanvasLevel = {
  version: 1;
  seed?: number;
  spawn: { position: Vec2; angle?: number };
  objects: readonly LevelObject[];
  liquids?: readonly { kind: LiquidKind; position: Vec2; amount: number; color?: LiquidColor }[];
};
const finite = (n: number) => Number.isFinite(n);
const point = (p: Vec2) => p && finite(p.x) && finite(p.y);
export function shapeVertices(shape: LevelShape): Vec2[] {
  if (shape.type === 'rectangle')
    return [
      { x: -shape.width / 2, y: -shape.height / 2 },
      { x: shape.width / 2, y: -shape.height / 2 },
      { x: shape.width / 2, y: shape.height / 2 },
      { x: -shape.width / 2, y: shape.height / 2 },
    ];
  if (shape.type === 'circle')
    return Array.from({ length: 24 }, (_, i) => ({
      x: Math.cos((i * Math.PI) / 12) * shape.radius,
      y: Math.sin((i * Math.PI) / 12) * shape.radius,
    }));
  return shape.vertices.map((p) => ({ ...p }));
}
export function validateLevel(level: CanvasLevel): CanvasLevel {
  if (
    !level ||
    typeof level !== 'object' ||
    level.version !== 1 ||
    !point(level.spawn?.position) ||
    (level.spawn.angle !== undefined && !finite(level.spawn.angle)) ||
    !Array.isArray(level.objects)
  )
    throw Error('Invalid level header or spawn');
  if (level.seed !== undefined && !finite(level.seed)) throw Error('Invalid level seed');
  const ids = new Set<string>();
  for (const object of level.objects) {
    if (!object || typeof object !== 'object') throw Error('Invalid level object');
    const {
      position: _position,
      angle: _angle,
      shape: _shape,
      appearance: _appearance,
      color: _color,
      visible: _visible,
      shadowHeightM: _shadowHeight,
      graphic: _graphic,
      ...capabilities
    } = object;
    for (const name of ['surface', 'trigger', 'paint', 'hud', 'pushable', 'crushable', 'object'])
      if (Object.hasOwn(capabilities, name))
        throw Error(`Canvas objects do not support ${name}: ${object.id}`);
    validateObjectSpec(capabilities);
    if (
      object.appearance !== undefined &&
      !['barrier', 'crate', 'barrel'].includes(object.appearance)
    )
      throw Error(`Invalid appearance: ${object.id}`);
    if (object.color !== undefined && (typeof object.color !== 'string' || !object.color.trim()))
      throw Error(`Invalid color: ${object.id}`);
    if (
      !object.id ||
      ids.has(object.id) ||
      !point(object.position) ||
      (object.angle !== undefined && !finite(object.angle))
    )
      throw Error('Object needs a unique ID and finite transform');
    ids.add(object.id);
    if (object.visible !== undefined && typeof object.visible !== 'boolean')
      throw Error(`Invalid visibility: ${object.id}`);
    if (
      object.shadowHeightM !== undefined &&
      (!finite(object.shadowHeightM) || object.shadowHeightM < 0 || object.shadowHeightM > 50)
    )
      throw Error(`Invalid shadow height: ${object.id}`);
    const shape = object.shape;
    if (
      object.graphic &&
      (shape?.type !== 'rectangle' ||
        typeof object.graphic.path !== 'string' ||
        !object.graphic.path.trim() ||
        !Array.isArray(object.graphic.viewBox) ||
        object.graphic.viewBox.length !== 4 ||
        object.graphic.viewBox.some((n: number) => !finite(n)) ||
        object.graphic.viewBox[2] <= 0 ||
        object.graphic.viewBox[3] <= 0 ||
        (object.graphic.layers !== undefined &&
          (!Array.isArray(object.graphic.layers) ||
            !object.graphic.layers.length ||
            object.graphic.layers.some(
              (layer: { path: string; color: string }) =>
                typeof layer.path !== 'string' ||
                !layer.path.trim() ||
                typeof layer.color !== 'string' ||
                !layer.color.trim(),
            ))))
    )
      throw Error(`Invalid object graphic: ${object.id}`);
    if (!shape || !['rectangle', 'circle', 'polygon'].includes(shape.type))
      throw Error(`Invalid shape: ${object.id}`);
    if (
      shape.type === 'rectangle' &&
      (!finite(shape.width) || !finite(shape.height) || shape.width <= 0 || shape.height <= 0)
    )
      throw Error(`Invalid rectangle: ${object.id}`);
    if (shape.type === 'circle' && (!finite(shape.radius) || shape.radius <= 0))
      throw Error(`Invalid circle: ${object.id}`);
    if (shape.type === 'polygon') {
      if (
        !Array.isArray(shape.vertices) ||
        shape.vertices.length < 3 ||
        shape.vertices.length > 64 ||
        !shape.vertices.every(point)
      )
        throw Error(`Invalid polygon: ${object.id}`);
      let sign = 0;
      for (let i = 0; i < shape.vertices.length; i++) {
        const a = shape.vertices[i],
          b = shape.vertices[(i + 1) % shape.vertices.length],
          c = shape.vertices[(i + 2) % shape.vertices.length];
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cross) < 1e-8) continue;
        if (sign && Math.sign(cross) !== sign) throw Error(`Polygon must be convex: ${object.id}`);
        sign = Math.sign(cross);
      }
      if (!sign) throw Error(`Degenerate polygon: ${object.id}`);
      for (let i = 0; i < shape.vertices.length; i++) {
        const a = shape.vertices[i],
          b = shape.vertices[(i + 1) % shape.vertices.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-8)
          throw Error(`Duplicate polygon vertex: ${object.id}`);
        for (const p of shape.vertices)
          if (((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) * sign < -1e-8)
            throw Error(`Polygon must be simple and convex: ${object.id}`);
      }
    }
    const angle = object.angle ?? 0,
      c = Math.cos(angle),
      sn = Math.sin(angle);
    if (
      shapeVertices(shape).some(
        (p) =>
          !finite((object.position.x + p.x * c - p.y * sn) * 28) ||
          !finite((object.position.y + p.x * sn + p.y * c) * 28),
      )
    )
      throw Error(`Object transform exceeds numeric range: ${object.id}`);
  }
  for (const liquid of level.liquids ?? [])
    if (
      !Object.hasOwn(liquidConfig, liquid.kind) ||
      !point(liquid.position) ||
      !finite(liquid.amount) ||
      liquid.amount <= 0 ||
      (liquid.color !== undefined && liquid.color.length !== 3) ||
      liquid.color?.some((n) => !finite(n) || n < 0 || n > 255)
    )
      throw Error('Invalid level liquid');
  return JSON.parse(JSON.stringify(level)) as CanvasLevel;
}
