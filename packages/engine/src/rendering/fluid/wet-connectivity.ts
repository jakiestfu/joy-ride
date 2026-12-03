import type { Vec2 } from '../../vehicle/simulation';

/** Coarse wet footprints for connected fire spread. */
export type WetGrid = { fuel: Float32Array; spacing: number; point(index: number): Vec2 };
export function sampleWetGrid(
  density: Float32Array,
  resolution: number,
  rect: { x: number; y: number; width: number; height: number },
) {
  const size = Math.ceil(resolution / 4),
    fuel = new Float32Array(size * size),
    spacing = rect.width / size;
  for (let y = 0; y < resolution; y++)
    for (let x = 0; x < resolution; x++) {
      const i = Math.floor(y / 4) * size + Math.floor(x / 4);
      fuel[i] = Math.max(fuel[i], density[y * resolution + x]);
    }
  return {
    size,
    fuel,
    spacing,
    point: (index: number) => ({
      x: rect.x + ((index % size) + 0.5) * spacing,
      y: rect.y + (Math.floor(index / size) + 0.5) * spacing,
    }),
  };
}
export function wetGraph<T extends WetGrid>(fields: readonly T[]) {
  const nodes = fields.flatMap((field) =>
    Array.from(field.fuel, (fuel, i) => ({ field, i, fuel, point: field.point(i) })).filter(
      (n) => n.fuel >= 0.035,
    ),
  );
  const cellSize = Math.max(1, ...fields.map((f) => f.spacing)) * 2;
  const key = (p: Vec2) => `${Math.floor(p.x / cellSize)},${Math.floor(p.y / cellSize)}`;
  const cells = new Map<string, number[]>();
  nodes.forEach((node, i) => {
    const k = key(node.point),
      list = cells.get(k) ?? [];
    list.push(i);
    cells.set(k, list);
  });
  const nearby = function* (point: Vec2, radius: number) {
    const reach = Math.ceil(radius / cellSize);
    const cx = Math.floor(point.x / cellSize),
      cy = Math.floor(point.y / cellSize);
    for (let dx = -reach; dx <= reach; dx++)
      for (let dy = -reach; dy <= reach; dy++)
        for (const next of cells.get(`${cx + dx},${cy + dy}`) ?? []) yield next;
  };
  const neighbors = function* (index: number) {
    const source = nodes[index];
    for (const next of nearby(source.point, cellSize)) {
      const target = nodes[next],
        distance = Math.hypot(source.point.x - target.point.x, source.point.y - target.point.y);
      if (distance <= (source.field.spacing + target.field.spacing) * 0.74)
        yield { next, distance };
    }
  };
  return { nodes, neighbors, nearby, cellSize };
}
