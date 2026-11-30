/** Visual discharge simulation. It does not damage, ignite, or electrify game objects. */
export type ElectricPoint = { x: number; y: number };
export type ElectricityShape =
  | { kind: 'point'; center: ElectricPoint; radius: number }
  | {
      kind: 'surface';
      points: readonly ElectricPoint[];
      holes?: readonly (readonly ElectricPoint[])[];
    }
  | { kind: 'path'; points: readonly ElectricPoint[]; width: number; closed?: boolean };
export type ElectricityDomain = {
  shape: ElectricityShape;
  sources: readonly ElectricPoint[];
  targets: readonly ElectricPoint[];
};
export type ElectricityOptions = {
  seed?: number;
  /** Approximate irregular lattice spacing, in local drawing units. */
  spacing?: number;
  /** Maximum field size, independent of the surface's pixel area. */
  maxNodes?: number;
  strikesPerSecond?: number;
  branching?: number;
  intensity?: number;
  /** Fraction of airy field filaments, distinct from hot arc channels. */
  corona?: number;
  nearbyTargets?: boolean;
};
export type ElectricSegment = {
  start: ElectricPoint;
  end: ElectricPoint;
  energy: number;
  distance: number;
  length: number;
  branch: boolean;
};
export type ElectricityDischarge = {
  source: ElectricPoint;
  target: ElectricPoint;
  segments: readonly ElectricSegment[];
};
type Node = ElectricPoint & { links: number[] };
export type ElectricityEmission = {
  point: ElectricPoint;
  direction: ElectricPoint;
  strength: number;
};
type ChannelVertex = {
  position: ElectricPoint;
  rest: ElectricPoint;
  velocity: ElectricPoint;
  parent: number;
  children: number[];
  base: number;
  charge: number;
  arc: number;
  node: number;
  diffuse: boolean;
  clearance: number;
  motionRadius: number;
};
type Leader = {
  direction?: ElectricPoint;
  at: number;
  vertex: number;
  distance: number;
  branch: boolean;
  steps: number;
  limit: number;
  budget: number;
  energy: number;
  diffuse: boolean;
};
/** Captured when a channel is born. Moving an emitter never drags existing plasma. */
export type ElectricityFrame = {
  x: number;
  y: number;
  angle: number;
  scaleX: number;
  scaleY: number;
  width: number;
};
function framedPoint(
  point: ElectricPoint,
  frame?: ElectricityFrame,
  vector = false,
): ElectricPoint {
  if (!frame) return { ...point };
  const x = point.x * frame.scaleX,
    y = point.y * frame.scaleY;
  const c = Math.cos(frame.angle),
    s = Math.sin(frame.angle);
  return { x: (vector ? 0 : frame.x) + x * c - y * s, y: (vector ? 0 : frame.y) + x * s + y * c };
}
function frameInstance(output: Float32Array, i: number, frame?: ElectricityFrame) {
  if (!frame) return;
  const c = Math.cos(frame.angle),
    s = Math.sin(frame.angle);
  for (const k of [0, 2]) {
    const x = output[i + k] * frame.scaleX,
      y = output[i + k + 1] * frame.scaleY;
    output[i + k] = frame.x + x * c - y * s;
    output[i + k + 1] = frame.y + x * s + y * c;
  }
  output[i + 4] *= frame.width;
  output[i + 8] *= frame.scaleX;
  output[i + 9] *= frame.scaleX;
}
type Stroke = {
  frame?: ElectricityFrame;
  segments: ElectricSegment[];
  vertices: ChannelVertex[];
  fronts: Leader[];
  potential: Float32Array;
  scratch: Float32Array;
  grounded: Uint8Array;
  hops: Int32Array;
  target: number;
  source: number;
  age: number;
  life: number;
  seed: number;
  connected: boolean;
  noise: number;
  drive: number;
  pulse: number;
  sparkTimer: number;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const distance = (a: ElectricPoint, b: ElectricPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function polygonContains(points: readonly ElectricPoint[], p: ElectricPoint) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}
function edgeDistance(p: ElectricPoint, a: ElectricPoint, b: ElectricPoint) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy), 0, 1);
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function crossesPolygon(a: ElectricPoint, b: ElectricPoint, polygon: readonly ElectricPoint[]) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const c = polygon[j],
      d = polygon[i],
      sx = d.x - c.x,
      sy = d.y - c.y;
    const determinant = dx * sy - dy * sx;
    if (Math.abs(determinant) < 1e-9) continue;
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / determinant;
    const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / determinant;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}
function conductiveEdge(shape: ElectricityShape, a: ElectricPoint, b: ElectricPoint) {
  if (shape.kind === 'point') return true; // A disk is convex and both endpoints are inside.
  if (shape.kind === 'surface')
    return (
      !crossesPolygon(a, b, shape.points) &&
      !(shape.holes ?? []).some((hole) => crossesPolygon(a, b, hole))
    );
  const samples = Math.max(8, Math.ceil(distance(a, b) / 0.75));
  for (let sample = 1; sample < samples; sample++)
    if (
      !electricityContains(shape, {
        x: a.x + ((b.x - a.x) * sample) / samples,
        y: a.y + ((b.y - a.y) * sample) / samples,
      })
    )
      return false;
  return true;
}
export function electricityContains(shape: ElectricityShape, p: ElectricPoint): boolean {
  if (shape.kind === 'point') return distance(p, shape.center) <= shape.radius;
  if (shape.kind === 'surface')
    return (
      polygonContains(shape.points, p) &&
      !(shape.holes ?? []).some((hole) => polygonContains(hole, p))
    );
  const n = shape.points.length;
  for (let i = 1; i < n; i++)
    if (edgeDistance(p, shape.points[i - 1], shape.points[i]) <= shape.width / 2) return true;
  return (
    !!shape.closed &&
    n > 1 &&
    edgeDistance(p, shape.points[n - 1], shape.points[0]) <= shape.width / 2
  );
}
export function electricityBounds(shape: ElectricityShape) {
  if (shape.kind === 'point')
    return {
      x: shape.center.x - shape.radius,
      y: shape.center.y - shape.radius,
      width: shape.radius * 2,
      height: shape.radius * 2,
    };
  const padding = shape.kind === 'path' ? shape.width / 2 : 0;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of shape.points) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return {
    x: left - padding,
    y: top - padding,
    width: right - left + padding * 2,
    height: bottom - top + padding * 2,
  };
}

function clearance(shape: ElectricityShape, p: ElectricPoint) {
  if (shape.kind === 'point') return Math.max(0, shape.radius - distance(p, shape.center));
  let nearest = Infinity;
  const edges = (points: readonly ElectricPoint[], closed: boolean) => {
    for (let i = 1; i < points.length; i++)
      nearest = Math.min(nearest, edgeDistance(p, points[i - 1], points[i]));
    if (closed && points.length > 1)
      nearest = Math.min(nearest, edgeDistance(p, points.at(-1)!, points[0]));
  };
  if (shape.kind === 'path') {
    edges(shape.points, !!shape.closed);
    return Math.max(0, shape.width / 2 - nearest);
  }
  edges(shape.points, true);
  for (const hole of shape.holes ?? []) edges(hole, true);
  return nearest;
}

/** Stateful visual plasma model: incremental dielectric leaders, retained ionization,
 * damped channel motion and transported current. Not a calibrated Maxwell solver. */
export class ElectricitySimulation {
  onDischarge?: (discharge: ElectricityDischarge) => void;
  onEmission?: (emission: ElectricityEmission) => void;
  private emissionFrame?: ElectricityFrame;
  /** Applies only to future channels, in stable scene coordinates. */
  setEmissionFrame(frame?: ElectricityFrame) {
    this.emissionFrame = frame ? { ...frame } : undefined;
  }
  private nodes: Node[] = [];
  private ionization = new Float32Array(0);
  private ionScratch = new Float32Array(0);
  private sources: number[] = [];
  private targets: number[] = [];
  private strokes: Stroke[] = [];
  private sourceCursor = 0;
  private randomState: number;
  private nextStrike = 0;
  private accumulator = 0;
  private elapsed = 0;
  private sparkBudget = 0;
  private disposed = false;
  private shape: ElectricityShape;
  private options: Required<ElectricityOptions>;
  private _spacing = 10;
  constructor(domain: ElectricityDomain, options: ElectricityOptions = {}) {
    this.options = {
      seed: 1,
      spacing: 9,
      maxNodes: 1800,
      strikesPerSecond: 5,
      branching: 0.6,
      intensity: 1,
      corona: 0,
      nearbyTargets: false,
      ...options,
    };
    this.randomState = this.options.seed >>> 0 || 1;
    this.shape = domain.shape;
    this.setDomain(domain);
  }
  private random() {
    let x = this.randomState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.randomState = x >>> 0;
    return this.randomState / 4294967296;
  }
  configure(
    options: Pick<
      ElectricityOptions,
      'strikesPerSecond' | 'branching' | 'intensity' | 'corona' | 'nearbyTargets'
    >,
  ) {
    Object.assign(this.options, options);
  }
  get stats() {
    return {
      nodes: this.nodes.length,
      segments: this.strokes.reduce((n, s) => n + s.segments.length, 0),
      strokes: this.strokes.length,
      spacing: this._spacing,
      growing: this.strokes.filter((s) => !s.connected).length,
      ionizedNodes: this.ionization.reduce((n, v) => n + (v > 0.08 ? 1 : 0), 0),
    };
  }
  setDomain(domain: ElectricityDomain) {
    if (this.disposed) return;
    this.shape = domain.shape;
    this.nodes = [];
    this.strokes = [];
    this.sources = [];
    this.targets = [];
    this.nextStrike = 0;
    this.accumulator = 0;
    this.ionization = new Float32Array(0);
    const bounds = electricityBounds(domain.shape);
    if (
      !Number.isFinite(bounds.width) ||
      !Number.isFinite(bounds.height) ||
      bounds.width <= 0 ||
      bounds.height <= 0
    )
      return;
    const budget = clamp(Math.floor(finite(this.options.maxNodes, 1800)), 64, 4096);
    const spacing = Math.max(
      3,
      finite(this.options.spacing, 9),
      Math.sqrt((bounds.width * bounds.height) / budget) * 1.1,
      bounds.width / 512,
      bounds.height / 512,
    );
    this._spacing = spacing;
    const columns = Math.ceil(bounds.width / spacing) + 1,
      rows = Math.ceil(bounds.height / spacing) + 1;
    const indices = new Int32Array(columns * rows).fill(-1);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const p = {
          x: bounds.x + (x + 0.2 + this.random() * 0.6) * spacing,
          y: bounds.y + (y + 0.2 + this.random() * 0.6) * spacing,
        };
        if (this.nodes.length >= budget || !electricityContains(this.shape, p)) continue;
        indices[y * columns + x] = this.nodes.length;
        this.nodes.push({ ...p, links: [] });
      }
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const index = indices[y * columns + x];
        if (index < 0) continue;
        const a = this.nodes[index];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx,
              yy = y + dy;
            if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= columns || yy >= rows) continue;
            const next = indices[yy * columns + xx];
            if (next < 0) continue;
            if (conductiveEdge(this.shape, a, this.nodes[next])) a.links.push(next);
          }
      }
    this.ionization = new Float32Array(this.nodes.length);
    this.ionScratch = new Float32Array(this.nodes.length);
    this.setElectrodes(domain.sources, domain.targets);
  }
  setElectrodes(sources: readonly ElectricPoint[], targets?: readonly ElectricPoint[]) {
    if (this.disposed) return;
    this.sources = sources.map((p) => this.closest(p)).filter((n) => n >= 0);
    this.sourceCursor = 0;
    if (targets) this.targets = targets.map((p) => this.closest(p)).filter((n) => n >= 0);
  }
  private closest(p: ElectricPoint) {
    let found = -1,
      best = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const d = distance(this.nodes[i], p);
      if (d < best) {
        found = i;
        best = d;
      }
    }
    return found;
  }
  private relax(stroke: Stroke, iterations: number) {
    for (let step = 0; step < iterations; step++) {
      const input = stroke.potential,
        output = stroke.scratch;
      for (let i = 0; i < this.nodes.length; i++) {
        if (i === stroke.target) {
          output[i] = 1;
          continue;
        }
        if (stroke.grounded[i]) {
          output[i] = 0;
          continue;
        }
        const links = this.nodes[i].links;
        let sum = 0;
        for (let j = 0; j < links.length; j++) sum += input[links[j]];
        output[i] = links.length ? sum / links.length : 0;
      }
      stroke.potential = output;
      stroke.scratch = input;
    }
  }
  private strike() {
    if (
      this.strokes.length >= 10 ||
      !this.nodes.length ||
      !this.sources.length ||
      !this.targets.length
    )
      return;
    const source = this.sources[this.sourceCursor];
    this.sourceCursor = (this.sourceCursor + 1) % this.sources.length;
    let farthest = 0;
    for (const i of this.targets)
      farthest = Math.max(farthest, distance(this.nodes[source], this.nodes[i]));
    const candidates = this.targets.filter((i) => {
      const d = distance(this.nodes[source], this.nodes[i]);
      return this.options.nearbyTargets
        ? d > Math.max(this._spacing * 3, farthest * 0.16) && d < farthest * 0.65
        : d >= farthest * 0.6;
    });
    const choices = candidates.length ? candidates : this.targets;
    let target = choices[Math.floor(this.random() * choices.length)];
    if (target === source) target = this.targets.find((i) => i !== source) ?? source;
    if (target === source) return;
    const n = this.nodes.length,
      hops = new Int32Array(n).fill(-1),
      queue = new Int32Array(n);
    hops[target] = 0;
    queue[0] = target;
    let head = 0,
      tail = 1;
    while (head < tail) {
      const at = queue[head++];
      for (const next of this.nodes[at].links)
        if (hops[next] < 0) {
          hops[next] = hops[at] + 1;
          queue[tail++] = next;
        }
    }
    if (hops[source] < 0) return;
    const potential = new Float32Array(n),
      grounded = new Uint8Array(n);
    grounded[source] = 1;
    const total = Math.max(1, hops[source]);
    for (let i = 0; i < n; i++)
      potential[i] = hops[i] < 0 ? 0 : clamp(1 - hops[i] / (total + 2), 0.01, 1);
    const root = this.vertex(this.nodes[source], -1, 1, 0, source, false);
    const stroke: Stroke = {
      frame: this.emissionFrame ? { ...this.emissionFrame } : undefined,
      segments: [],
      vertices: [root],
      fronts: [
        {
          at: source,
          vertex: 0,
          distance: 0,
          branch: false,
          steps: 0,
          limit: 256,
          budget: 0,
          energy: 1,
          diffuse: false,
        },
      ],
      potential,
      scratch: new Float32Array(n),
      grounded,
      hops,
      target,
      source,
      age: 0,
      life: 0.75 + this.random() * 0.35,
      seed: this.random(),
      connected: false,
      noise: 0,
      drive: 0.6,
      pulse: 0,
      sparkTimer: 0.02,
    };
    stroke.fronts[0].diffuse = this.random() < this.options.corona * 0.45;
    this.relax(stroke, 12);
    this.strokes.push(stroke);
  }
  private vertex(
    p: ElectricPoint,
    parent: number,
    base: number,
    arc: number,
    node: number,
    diffuse: boolean,
  ): ChannelVertex {
    return {
      position: { x: p.x, y: p.y },
      rest: { x: p.x, y: p.y },
      velocity: { x: 0, y: 0 },
      parent,
      children: [],
      base,
      charge: 0,
      arc,
      node,
      diffuse,
      clearance: clearance(this.shape, p),
      motionRadius: 3,
    };
  }
  private choose(stroke: Stroke, front: Leader) {
    const links = this.nodes[front.at].links;
    const weight = (next: number) => {
      if (
        stroke.grounded[next] ||
        stroke.hops[next] < 0 ||
        (!front.branch && stroke.hops[next] >= stroke.hops[front.at])
      )
        return 0;
      const advance = stroke.hops[front.at] - stroke.hops[next];
      if (front.branch && front.direction) {
        if (next === stroke.target) return 0;
        const dx = this.nodes[next].x - this.nodes[front.at].x;
        const dy = this.nodes[next].y - this.nodes[front.at].y;
        const alignment =
          (dx * front.direction.x + dy * front.direction.y) / Math.max(0.001, Math.hypot(dx, dy));
        // Side leaders explore fresh dielectric instead of forming parallel paths
        // back to the same terminal. Their children fork away from this heading.
        return Math.pow(Math.max(0.02, alignment + 0.25), 2) * (0.6 + stroke.potential[next] * 0.4);
      }
      return (
        Math.pow(Math.max(0.015, stroke.potential[next]), 1.7) *
        (advance > 0 ? 3.5 : 0.25) *
        (1 + this.ionization[next] * 4)
      );
    };
    let sum = 0;
    for (const next of links) sum += weight(next);
    if (!sum) return -1;
    let pick = this.random() * sum;
    for (const next of links) {
      pick -= weight(next);
      if (pick <= 0 && weight(next) > 0) return next;
    }
    return -1;
  }
  private grow(stroke: Stroke, dt: number) {
    // Only the live frontier changes topology. Existing channels are retained.
    for (let f = stroke.fronts.length - 1; f >= 0; f--) {
      const front = stroke.fronts[f];
      front.budget += dt * (front.branch ? 1250 : 3200);
      let count = 0;
      while (front.budget >= this._spacing * 0.55 && count++ < 8) {
        const next = this.choose(stroke, front);
        if (next < 0 || front.steps >= front.limit || stroke.segments.length >= 690) {
          stroke.fronts.splice(f, 1);
          break;
        }
        const a = this.nodes[front.at],
          b = this.nodes[next],
          len = distance(a, b);
        if (front.budget < len) break;
        front.budget -= len;
        const normal = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
        let previous = front.vertex;
        const pieces = Math.max(2, Math.ceil(len / 4));
        const jitter = (this.random() - 0.5) * Math.min(3, this._spacing * 0.3);
        for (let piece = 1; piece <= pieces; piece++) {
          const t = piece / pieces,
            base = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          const candidate = {
            x: base.x + normal.x * Math.sin(t * Math.PI) * jitter,
            y: base.y + normal.y * Math.sin(t * Math.PI) * jitter,
          };
          const from = stroke.vertices[previous].position;
          const p =
            electricityContains(this.shape, candidate) &&
            conductiveEdge(this.shape, stroke.vertices[previous].rest, candidate) &&
            conductiveEdge(this.shape, from, candidate) &&
            conductiveEdge(this.shape, candidate, b)
              ? candidate
              : base;
          const energy =
            front.energy * (front.branch ? Math.max(0.08, 1 - front.steps / front.limit) : 1);
          const vertex = this.vertex(
            p,
            previous,
            energy,
            front.distance + len * t,
            next,
            front.diffuse,
          );
          const parent = stroke.vertices[previous],
            edgeLength = distance(parent.rest, vertex.rest);
          // A Lipschitz clearance bound for the complete edge, cached at creation.
          const mid = { x: (parent.rest.x + p.x) / 2, y: (parent.rest.y + p.y) / 2 };
          const margin =
            Math.max(
              0,
              Math.min(parent.clearance, vertex.clearance, clearance(this.shape, mid)) -
                edgeLength / 4,
            ) * 0.45;
          parent.motionRadius = Math.min(parent.motionRadius, margin);
          vertex.motionRadius = Math.min(3, margin);
          const to = stroke.vertices.length;
          stroke.vertices[previous].children.push(to);
          stroke.vertices.push(vertex);
          stroke.segments.push({
            start: from,
            end: vertex.position,
            energy,
            distance: stroke.vertices[previous].arc,
            length: distance(from, p),
            branch: front.branch,
          });
          previous = to;
        }
        front.vertex = previous;
        front.distance += len;
        front.at = next;
        front.steps++;
        stroke.grounded[next] = 1;
        this.ionization[next] = Math.min(1, this.ionization[next] + 0.28);
        if (!front.branch && front.steps % 3 === 0) this.relax(stroke, 2);
        if (
          (!front.branch || (this.options.branching > 1 && front.energy > 0.2)) &&
          front.steps > 2 &&
          stroke.fronts.length < 9 &&
          this.random() < this.options.branching * (front.branch ? 0.08 : 0.26)
        ) {
          const side = this.random() < 0.5 ? -1 : 1;
          const direction =
            this.options.branching > 1
              ? {
                  x: normal.x * side * 0.85 + ((b.x - a.x) / len) * 0.35,
                  y: normal.y * side * 0.85 + ((b.y - a.y) / len) * 0.35,
                }
              : undefined;
          stroke.fronts.push({
            direction,
            at: next,
            vertex: previous,
            distance: front.distance,
            branch: true,
            steps: 0,
            limit:
              2 + Math.floor(this.random() * (7 + Math.max(0, this.options.branching - 1) * 10)),
            budget: 0,
            energy: front.energy * (0.45 + this.random() * 0.2),
            diffuse: this.random() < this.options.corona,
          });
        }
        if (next === stroke.target) {
          stroke.fronts.splice(f, 1);
          if (!front.branch && !stroke.connected) {
            stroke.connected = true;
            stroke.pulse = 0.2;
            this.onDischarge?.({
              source: framedPoint(this.nodes[stroke.source], stroke.frame),
              target: framedPoint(this.nodes[stroke.target], stroke.frame),
              segments: stroke.frame
                ? stroke.segments.map((segment) => ({
                    ...segment,
                    start: framedPoint(segment.start, stroke.frame),
                    end: framedPoint(segment.end, stroke.frame),
                  }))
                : stroke.segments,
            });
          }
          break;
        }
      }
    }
  }
  private advance(stroke: Stroke, dt: number) {
    stroke.age += dt;
    this.grow(stroke, dt);
    // A driven, lossy channel remains conducting between localized current surges.
    stroke.noise += -stroke.noise * 8 * dt + (this.random() - 0.5) * Math.sqrt(dt) * 1.6;
    stroke.pulse *= Math.exp(-dt * 18);
    const voltage =
      0.57 +
      0.15 * Math.sin(this.elapsed * 3.4 + stroke.seed * 17) +
      stroke.noise * 0.24 +
      stroke.pulse;
    stroke.drive += (clamp(voltage, 0.25, 1) - stroke.drive) * (1 - Math.exp(-dt * 12));
    const damping = Math.exp(-dt * 11),
      response = 1 - Math.exp(-dt * 36);
    for (let i = 0; i < stroke.vertices.length; i++) {
      const vertex = stroke.vertices[i];
      const wave = 0.9 + 0.1 * Math.sin(this.elapsed * 15 - vertex.arc * 0.035 + stroke.seed * 9);
      const upstream = vertex.parent < 0 ? stroke.drive : stroke.vertices[vertex.parent].charge;
      const requested = (stroke.drive * 0.78 + upstream * 0.22) * vertex.base * wave;
      vertex.charge += (requested - vertex.charge) * response;
      if (this.options.corona > 0)
        this.ionization[vertex.node] = Math.min(
          1,
          this.ionization[vertex.node] + dt * vertex.charge * 0.8,
        );
      if (vertex.parent < 0 || vertex.node === stroke.target) continue;
      const p = vertex.position,
        r = vertex.rest,
        v = vertex.velocity;
      // Incompressible 2D curl forcing plus elastic restoration; no endpoint teleport.
      const x = r.x * 0.031,
        y = r.y * 0.031,
        t = this.elapsed;
      const curlX =
        Math.sin(x + t * 0.8) * Math.cos(y - t * 1.1) + 0.4 * Math.cos(x * 2.7 - y * 1.9 + t * 2.6);
      const curlY =
        -Math.cos(x + t * 0.8) * Math.sin(y - t * 1.1) +
        0.4 * Math.sin(x * 2.7 - y * 1.9 + t * 2.6);
      v.x = (v.x + ((r.x - p.x) * 65 + curlX * 130) * dt) * damping;
      v.y = (v.y + ((r.y - p.y) * 65 + curlY * 130) * dt) * damping;
      const candidate = { x: p.x + v.x * dt, y: p.y + v.y * dt };
      const ox = candidate.x - r.x,
        oy = candidate.y - r.y,
        offset = Math.hypot(ox, oy);
      if (offset > vertex.motionRadius && offset > 0) {
        p.x = r.x + (ox / offset) * vertex.motionRadius;
        p.y = r.y + (oy / offset) * vertex.motionRadius;
        v.x *= 0.4;
        v.y *= 0.4;
      } else {
        p.x = candidate.x;
        p.y = candidate.y;
      }
    }
    stroke.sparkTimer -= dt;
    if (
      stroke.sparkTimer <= 0 &&
      this.sparkBudget >= 1 &&
      stroke.vertices.length > 3 &&
      stroke.age < stroke.life - 0.15
    ) {
      const vertex = stroke.vertices[Math.floor(this.random() * (stroke.vertices.length - 1)) + 1];
      if (vertex.charge > 0.12) {
        const parent = stroke.vertices[vertex.parent].position,
          dx = vertex.position.x - parent.x,
          dy = vertex.position.y - parent.y,
          sign = this.random() < 0.5 ? -1 : 1;
        this.onEmission?.({
          point: framedPoint(vertex.position, stroke.frame),
          direction: framedPoint({ x: -dy * sign, y: dx * sign }, stroke.frame, true),
          strength: 0.2 + vertex.charge * 0.35,
        });
        this.sparkBudget--;
      }
      stroke.sparkTimer = 0.075 + this.random() * 0.09;
    }
  }
  step(dt: number) {
    if (this.disposed) return;
    this.accumulator += clamp(finite(dt, 0), 0, 0.05);
    const h = 1 / 120;
    while (this.accumulator >= h - 1e-9) {
      this.accumulator -= h;
      this.elapsed += h;
      this.sparkBudget = Math.min(3, this.sparkBudget + h * 36);
      if (this.options.corona > 0) {
        for (let i = 0; i < this.nodes.length; i++) {
          const links = this.nodes[i].links;
          let sum = 0;
          for (const next of links) sum += this.ionization[next];
          const value = this.ionization[i],
            average = links.length ? sum / links.length : value;
          this.ionScratch[i] = Math.max(0, value + (average - value) * h * 18 - value * h * 1.4);
        }
        const swap = this.ionization;
        this.ionization = this.ionScratch;
        this.ionScratch = swap;
      } else for (let i = 0; i < this.ionization.length; i++) this.ionization[i] *= 0.99;
      for (let i = this.strokes.length - 1; i >= 0; i--) {
        const stroke = this.strokes[i];
        this.advance(stroke, h);
        if (stroke.age >= stroke.life) this.strokes.splice(i, 1);
      }
      this.nextStrike -= h;
      if (this.nextStrike <= 0 && this.options.strikesPerSecond > 0) {
        this.strike();
        this.nextStrike =
          (0.8 + this.random() * 0.4) / clamp(this.options.strikesPerSecond, 0.1, 30);
      }
    }
  }
  discharge(channels = 1) {
    if (this.disposed) return;
    for (let i = 0; i < clamp(Math.round(finite(channels, 1)), 1, 4); i++) this.strike();
    this.nextStrike =
      (0.8 + this.random() * 0.4) / clamp(finite(this.options.strikesPerSecond, 1), 0.1, 30);
  }
  writeInstances(output: Float32Array, offset = 0) {
    const start = Math.min(
      Math.floor(output.length / 10),
      Math.max(0, Math.floor(finite(offset, 0))),
    );
    let count = start;
    const intensity = clamp(finite(this.options.intensity, 1), 0, 3);
    for (let s = this.strokes.length - 1; s >= 0; s--) {
      const stroke = this.strokes[s],
        remaining = clamp((stroke.life - stroke.age) / 0.24, 0, 1),
        fade = remaining * remaining * (3 - 2 * remaining);
      for (let j = 0; j < stroke.segments.length; j++) {
        if (count * 10 + 10 > output.length) return count - start;
        const segment = stroke.segments[j],
          vertex = stroke.vertices[j + 1],
          parent = stroke.vertices[vertex.parent];
        const energy = (vertex.charge + parent.charge) * 0.5 * intensity * fade;
        if (energy < 0.008) continue;
        const i = count++ * 10;
        output[i] = segment.start.x;
        output[i + 1] = segment.start.y;
        output[i + 2] = segment.end.x;
        output[i + 3] = segment.end.y;
        output[i + 4] = segment.branch ? 0.65 : 1.05;
        output[i + 5] = energy;
        output[i + 6] = stroke.seed;
        output[i + 7] = vertex.diffuse ? 3 : segment.branch ? 1 : 0;
        output[i + 8] = segment.distance;
        output[i + 9] = segment.distance + segment.length;
        frameInstance(output, i, stroke.frame);
      }
      for (let contact = 0; contact < (stroke.connected ? 2 : 1); contact++) {
        if (count * 10 + 10 > output.length) break;
        const point = contact === 0 ? stroke.vertices[0].position : this.nodes[stroke.target],
          i = count++ * 10;
        output[i] = point.x;
        output[i + 1] = point.y;
        output[i + 2] = point.x + 0.1;
        output[i + 3] = point.y;
        output[i + 4] = 1.25;
        output[i + 5] = stroke.drive * intensity * fade * 0.5;
        output[i + 6] = stroke.seed;
        output[i + 7] = 2;
        output[i + 8] = 0;
        output[i + 9] = 1;
        frameInstance(output, i, stroke.frame);
      }
    }
    if (this.options.corona > 0 && !this.emissionFrame) {
      const stride = Math.max(1, Math.ceil(this.nodes.length / 128));
      for (let node = 0; node < this.nodes.length; node += stride) {
        if (count * 10 + 10 > output.length) break;
        const energy = this.ionization[node] * this.options.corona * intensity * 0.7;
        if (energy < 0.01) continue;
        const point = this.nodes[node],
          i = count++ * 10;
        output[i] = point.x;
        output[i + 1] = point.y;
        output[i + 2] = point.x + 0.1;
        output[i + 3] = point.y;
        output[i + 4] = 0.9;
        output[i + 5] = energy;
        output[i + 6] = node / Math.max(1, this.nodes.length);
        output[i + 7] = 4;
        output[i + 8] = 0;
        output[i + 9] = 1;
      }
    }
    return count - start;
  }
  reset() {
    this.strokes = [];
    this.nextStrike = 0;
    this.accumulator = 0;
    this.ionization.fill(0);
  }
  dispose() {
    this.reset();
    this.nodes = [];
    this.sources = [];
    this.targets = [];
    this.ionization = new Float32Array(0);
    this.ionScratch = new Float32Array(0);
    this.onDischarge = undefined;
    this.onEmission = undefined;
    this.disposed = true;
  }
}
