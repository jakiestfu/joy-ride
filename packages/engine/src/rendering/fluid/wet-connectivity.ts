import type { Vec2 } from '../../vehicle/simulation';

/** Shared coarse wet footprint for fire fronts and electrical conduction. */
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

/** A discharge traverses the same graph as fire, in one bounded event rather than every frame. */
export function connectWetFields(fields: readonly WetGrid[], sources: readonly Vec2[], radius = 0) {
  const graph = wetGraph(fields),
    parents = new Int32Array(graph.nodes.length).fill(-2),
    queue: number[] = [];
  for (const source of sources)
    for (const i of graph.nearby(source, radius + graph.cellSize)) {
      const node = graph.nodes[i];
      if (
        parents[i] === -2 &&
        Math.hypot(node.point.x - source.x, node.point.y - source.y) <=
          radius + node.field.spacing * 0.75
      ) {
        parents[i] = -1;
        queue.push(i);
      }
    }
  for (let head = 0; head < queue.length; head++)
    for (const { next } of graph.neighbors(queue[head]))
      if (parents[next] === -2) {
        parents[next] = queue[head];
        queue.push(next);
      }
  const nearest = (point: Vec2, reach: number) => {
    let found = -1,
      distance = Infinity;
    for (const i of graph.nearby(point, reach + graph.cellSize)) {
      if (parents[i] === -2) continue;
      const n = graph.nodes[i],
        d = Math.hypot(n.point.x - point.x, n.point.y - point.y);
      if (d <= reach + n.field.spacing * 0.75 && d < distance) {
        found = i;
        distance = d;
      }
    }
    return found;
  };
  return {
    points: queue.map((i) => graph.nodes[i].point),
    contains: (point: Vec2, reach = 0) => nearest(point, reach) >= 0,
    intersects: (rect: { x: number; y: number; width: number; height: number }, pad = 0) => {
      const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      for (const i of graph.nearby(
        center,
        Math.hypot(rect.width, rect.height) / 2 + pad + graph.cellSize,
      )) {
        if (parents[i] === -2) continue;
        const node = graph.nodes[i],
          p = node.point,
          margin = pad + node.field.spacing * 0.5;
        if (
          p.x >= rect.x - margin &&
          p.x <= rect.x + rect.width + margin &&
          p.y >= rect.y - margin &&
          p.y <= rect.y + rect.height + margin
        )
          return true;
      }
      return false;
    },
    pathTo: (point: Vec2, reach = 0) => {
      let i = nearest(point, reach);
      const path: Vec2[] = [];
      while (i >= 0) {
        path.push(graph.nodes[i].point);
        i = parents[i];
      }
      return path.reverse();
    },
  };
}
