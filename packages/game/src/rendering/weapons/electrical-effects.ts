import { recordDriveCount } from '../performance';
import {
  ElectricitySimulation,
  type ElectricityDomain,
  type ElectricityFrame,
  type ElectricPoint,
} from './electricity';
import { WebGLElectricity, type ElectricityInstanceSource } from './webgl-electricity';

/** Shared by plasma shading and the existing spark/ember renderer. */
export const electricalWeaponPalette = {
  color: [0.58, 0.81, 1],
  corona: [0.25, 0.48, 0.9],
} as const;

export type ElectricalWeaponVisual = {
  phase: 'idle' | 'charging' | 'discharged';
  charge: number;
  target: ElectricPoint | null;
  dischargeAge: number;
  dischargeId: number;
  branches: readonly ElectricPoint[];
  paths?: readonly (readonly ElectricPoint[])[];
};
/** Stable scene/document pixels. Camera projection happens only when drawing. */
export type ElectricalVehicleFrame = {
  id: string;
  center: ElectricPoint;
  angle: number;
  pixelsPerMetre: number;
  lengthM: number;
  widthM: number;
  attractor: boolean;
  attractorRadiusM: number;
  electrified: boolean;
  lightning: ElectricalWeaponVisual;
};
type Field = { simulation: ElectricitySimulation; gain: number; pull: boolean };
type VehicleFields = {
  touched: number;
  dischargeId: number;
  field?: Field;
  charge?: Field;
  arc?: Field;
  halo?: Field;
  volume?: Volume;
  volumeTarget?: number;
};
type Strike = {
  data: Float32Array;
  age: number;
  source: ElectricPoint;
  target: ElectricPoint;
  shook: boolean;
};
type Volume = { center: ElectricPoint; radius: number; gain: number; pull?: boolean };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const unit = (angle: number, radius: number): ElectricPoint => ({
  x: Math.cos(angle) * radius,
  y: Math.sin(angle) * radius,
});
function fieldDomain(): ElectricityDomain {
  // No hole or vehicle-shaped boundary: channels cross through the excited region.
  return {
    shape: { kind: 'point', center: { x: 0, y: 0 }, radius: 154 },
    sources: Array.from({ length: 12 }, (_, i) => unit((i / 12) * Math.PI * 2, 126)),
    targets: Array.from({ length: 17 }, (_, i) => unit((i / 17) * Math.PI * 2 + 0.8, 102)),
  };
}
/** Multiscale leader corridor. The solver grows a branching conducting tree inside it. */
function arcDomain(seed: number): ElectricityDomain {
  let randomState = seed | 0;
  const random = () => {
    randomState ^= randomState << 13;
    randomState ^= randomState >>> 17;
    randomState ^= randomState << 5;
    return (randomState >>> 0) / 4294967296;
  };
  let points = [
    { x: 0, y: 0 },
    { x: 300, y: 0 },
  ];
  for (let depth = 0; depth < 5; depth++) {
    const next: ElectricPoint[] = [points[0]];
    const amplitude = 82 * Math.pow(0.54, depth);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      next.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + (random() - 0.5) * amplitude * 2 }, b);
    }
    points = next;
  }
  return {
    shape: { kind: 'path', points, width: 82 },
    sources: [{ x: 0, y: 0 }],
    targets: [{ x: 300, y: 0 }],
  };
}

/** Bounded, shared world-space plasma. Only newly born channels inherit an emitter pose. */
export class ElectricalEffects implements ElectricityInstanceSource {
  private readonly vehicles = new Map<string, VehicleFields>();
  private readonly visible: Field[] = [];
  private readonly strikes: Strike[] = [];
  private readonly volumes: Volume[] = [];
  private readonly scratch = new Float32Array(1200 * 10);
  private gpu: WebGLElectricity | null = null;
  private elapsed = 0;
  private emit?: (point: ElectricPoint, direction: ElectricPoint, strength: number) => void;
  private failed = false;
  private cameraOrigin: ElectricPoint = { x: 0, y: 0 };
  private cameraScale = 1;

  get active() {
    return this.visible.length > 0 || this.strikes.length > 0 || this.volumes.length > 0;
  }
  get stats() {
    const fields = [...this.vehicles.values()].flatMap((v) => [v.field, v.charge, v.arc, v.halo]);
    return {
      vehicles: this.vehicles.size,
      fields: fields.filter(Boolean).length,
      nodes: fields.reduce((n, f) => n + (f?.simulation.stats.nodes ?? 0), 0),
      visible: this.visible.length + this.strikes.length + this.volumes.length,
    };
  }
  private create(kind: 'field' | 'arc' | 'halo', seed: number): Field {
    const simulation = new ElectricitySimulation(
      kind === 'arc'
        ? arcDomain(seed)
        : kind === 'field'
          ? { ...fieldDomain(), targets: [{ x: 0, y: 0 }] }
          : fieldDomain(),
      {
        seed,
        spacing: kind === 'field' ? 13 : 11,
        maxNodes: kind === 'arc' ? 640 : kind === 'field' ? 520 : 330,
        strikesPerSecond: 0,
        branching: 0.65,
        corona: kind === 'field' ? 0.5 : 0,
        nearbyTargets: false,
      },
    );
    const field = { simulation, gain: 1, pull: kind === 'field' };
    simulation.onEmission = (e) => {
      this.emit?.(e.point, e.direction, e.strength * (field.pull ? 0.5 : 0.8));
    };
    return field;
  }
  private radial(field: Field, frame: ElectricalVehicleFrame, radiusM: number, gain: number) {
    const scale = (frame.pixelsPerMetre * radiusM) / 160;
    field.simulation.setEmissionFrame({
      x: frame.center.x,
      y: frame.center.y,
      // World orientation, independent of the vehicle's heading.
      angle: 0,
      scaleX: scale,
      scaleY: scale,
      width: clamp(scale, 0.65, 2),
    });
    field.gain = gain;
  }
  private tether(from: ElectricPoint, target: ElectricPoint, charge: number): ElectricityFrame {
    return {
      x: from.x,
      y: from.y,
      angle: Math.atan2(target.y - from.y, target.x - from.x),
      scaleX: Math.max(0.001, Math.hypot(target.x - from.x, target.y - from.y) / 300),
      scaleY:
        clamp(Math.hypot(target.x - from.x, target.y - from.y) / 300, 0.6, 3) *
        (0.95 - charge * 0.25),
      width: 0.75 + charge * 0.45,
    };
  }
  /** Freeze completed topology once. Neither emitter nor target motion can drag a strike. */
  private strike(field: Field, frame: ElectricalVehicleFrame, target: ElectricPoint) {
    const sim = field.simulation;
    sim.reset();
    sim.setEmissionFrame();
    sim.configure({ strikesPerSecond: 0, branching: 1.8, intensity: 1.8 });
    const emission = sim.onEmission;
    sim.onEmission = undefined;
    sim.discharge(1);
    // Grow the connected trunk and its secondary forks before capturing the return stroke.
    for (let i = 0; i < 24; i++) sim.step(1 / 60);
    sim.onEmission = emission;
    const count = sim.writeInstances(this.scratch);
    const local = this.scratch.slice(0, count * 10);
    const packets: number[] = [];
    const capture = (points: readonly ElectricPoint[], width: number, wet = false) => {
      if (points.length < 2) return;
      const lengths = [0];
      for (let i = 1; i < points.length; i++)
        lengths.push(
          lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y),
        );
      const total = lengths[lengths.length - 1];
      for (let j = 0; j < count && packets.length < 2200 * 10; j++) {
        const i = j * 10;
        for (const k of [0, 2]) {
          const along = clamp(local[i + k] / 300, 0, 1) * total;
          let segment = 1;
          while (segment < lengths.length - 1 && lengths[segment] < along) segment++;
          const a = points[segment - 1],
            b = points[segment];
          const span = Math.max(0.001, lengths[segment] - lengths[segment - 1]);
          const t = clamp((along - lengths[segment - 1]) / span, 0, 1);
          const spread = wet
            ? Math.min(0.15, (total / 300) * 0.1)
            : Math.min(3, Math.max(0.65, (total / 300) * 0.85));
          const across = local[i + k + 1] * spread;
          packets.push(
            a.x + (b.x - a.x) * t - ((b.y - a.y) / span) * across,
            a.y + (b.y - a.y) * t + ((b.x - a.x) / span) * across,
          );
        }
        // The return stroke travels from the terminal back towards the source.
        packets.push(
          local[i + 4] * width,
          local[i + 5],
          local[i + 6],
          local[i + 7],
          clamp(local[i] / 300, 0, 1),
          clamp(local[i + 2] / 300, 0, 1),
        );
      }
    };
    capture([frame.center, target], 1.25);
    for (const endpoint of frame.lightning.branches
      .filter((p) => Math.hypot(p.x - target.x, p.y - target.y) > 8)
      .slice(0, 4)) {
      capture([target, endpoint], 0.8);
      this.emit?.(endpoint, { x: endpoint.x - target.x, y: endpoint.y - target.y }, 1.2);
    }
    for (const path of frame.lightning.paths?.slice(0, 4) ?? []) {
      capture(path, 0.85, true);
      if (path.length) this.emit?.(path[path.length - 1], { x: 0, y: -1 }, 1.2);
    }
    this.strikes.push({
      data: new Float32Array(packets),
      age: 0,
      source: { ...frame.center },
      target: { ...target },
      shook: false,
    });
    if (this.strikes.length > 4) this.strikes.shift();
    this.emit?.(target, { x: target.x - frame.center.x, y: target.y - frame.center.y }, 2.8);
    this.emit?.(frame.center, { x: frame.center.x - target.x, y: frame.center.y - target.y }, 1.8);
    sim.reset();
  }
  step(
    dt: number,
    frames: readonly ElectricalVehicleFrame[],
    emit?: (point: ElectricPoint, direction: ElectricPoint, strength: number) => void,
    onStrike?: (point: ElectricPoint) => void,
  ) {
    const seconds = clamp(dt, 0, 0.05);
    this.elapsed += seconds;
    this.emit = emit;
    this.visible.length = 0;
    this.volumes.length = 0;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const strike = this.strikes[i];
      const before = strike.age;
      strike.age += seconds;
      if (!strike.shook && strike.age >= 0.075) {
        strike.shook = true;
        onStrike?.(strike.target);
        emit?.(strike.source, { x: 0, y: -1 }, 2.4);
      }
      // Eject sparks from actual channel segments as the return current crosses them.
      for (let j = 0; j < strike.data.length; j += 80) {
        const t = (1 - strike.data[j + 8]) * 0.075;
        if (before <= t && strike.age > t && before < 0.08)
          emit?.(
            { x: strike.data[j], y: strike.data[j + 1] },
            { x: strike.data[j + 3] - strike.data[j + 1], y: strike.data[j] - strike.data[j + 2] },
            0.6,
          );
      }
      if (strike.age > 1.5) this.strikes.splice(i, 1);
    }
    for (const fields of this.vehicles.values()) {
      fields.volumeTarget = 0;
      for (const field of [fields.field, fields.charge, fields.arc, fields.halo])
        field?.simulation.configure({ strikesPerSecond: 0 });
    }
    for (const frame of frames.slice(0, 6)) {
      const charging = frame.lightning.phase === 'charging';
      const discharged = frame.lightning.phase === 'discharged';
      if (!frame.attractor && !charging && !discharged && !frame.electrified) continue;
      let fields = this.vehicles.get(frame.id);
      if (!fields) {
        if (this.vehicles.size >= 8) this.release(this.vehicles.keys().next().value!);
        fields = { touched: this.elapsed, dischargeId: -1 };
        this.vehicles.set(frame.id, fields);
      }
      fields.touched = this.elapsed;
      const charge = clamp(frame.lightning.charge, 0, 1);
      if (frame.attractor) {
        const field = (fields.field ??= this.create('field', 131 + frame.id.length));
        field.simulation.configure({
          strikesPerSecond: 5,
          intensity: 0.95,
          corona: 0.6,
          branching: 0.35,
        });
        this.radial(field, frame, frame.attractorRadiusM, 0.9);
        fields.volume = {
          center: frame.center,
          radius: frame.attractorRadiusM * frame.pixelsPerMetre,
          pull: true,
          gain: fields.volume?.gain ?? 0,
        };
        fields.volumeTarget = 1.3;
      }
      if (charging) {
        const field = (fields.charge ??= this.create('field', 431 + frame.id.length));
        field.simulation.configure({
          strikesPerSecond: 5 + charge * 6,
          intensity: 1 + charge * 0.7,
        });
        this.radial(field, frame, 2.8 - charge * 0.8, 0.9);
        if (!frame.attractor) {
          fields.volume = {
            center: frame.center,
            radius: frame.pixelsPerMetre * (2.8 - charge * 0.8),
            gain: fields.volume?.gain ?? 0,
          };
          fields.volumeTarget = 0.25 + charge * 0.3;
        }
      }
      const target = frame.lightning.target;
      if ((charging || discharged) && target) {
        const arc = (fields.arc ??= this.create('arc', 761 + frame.id.length));
        if (discharged && frame.lightning.dischargeId !== fields.dischargeId)
          this.strike(arc, frame, target);
        if (charging) {
          arc.simulation.setEmissionFrame(this.tether(frame.center, target, charge));
          arc.simulation.configure({
            strikesPerSecond: 2 + charge * 7,
            branching: 0.9 + charge * 0.5,
            intensity: 0.6 + charge * 0.5,
          });
          arc.gain = Math.pow(charge, 1.4) * 0.9;
        }
      }
      if (frame.electrified) {
        const halo = (fields.halo ??= this.create('halo', 919 + frame.id.length));
        halo.simulation.configure({ strikesPerSecond: 8, intensity: 0.95 });
        this.radial(halo, frame, frame.lengthM * 0.7, 0.9);
      }
      fields.dischargeId = frame.lightning.dischargeId;
    }
    for (const [id, fields] of this.vehicles) {
      if (fields.volume) {
        fields.volume.gain +=
          ((fields.volumeTarget ?? 0) - fields.volume.gain) * (1 - Math.exp(-seconds * 10));
        if (fields.volume.gain > 0.003) this.volumes.push(fields.volume);
      }
      if (this.elapsed - fields.touched > 2) {
        this.release(id);
        continue;
      }
      for (const field of [fields.field, fields.charge, fields.arc, fields.halo]) {
        if (!field) continue;
        field.simulation.step(seconds);
        if (field.simulation.stats.strokes > 0) this.visible.push(field);
      }
    }
  }
  writeInstances(output: Float32Array, offset = 0) {
    let count = offset;
    const available = () => count * 10 + 10 <= output.length;
    for (const volume of this.volumes) {
      if (!available()) break;
      const x = this.cameraOrigin.x + volume.center.x * this.cameraScale,
        y = this.cameraOrigin.y + volume.center.y * this.cameraScale,
        i = count++ * 10;
      output.set(
        [
          x,
          y,
          x + 0.01,
          y,
          volume.radius * this.cameraScale,
          volume.gain,
          volume.pull ? 1 : 0,
          5,
          0,
          1,
        ],
        i,
      );
    }
    for (const strike of this.strikes) {
      for (let j = 0; j < strike.data.length && available(); j += 10) {
        const i = count++ * 10;
        output.set(strike.data.subarray(j, j + 10), i);
        const along = (strike.data[j + 8] + strike.data[j + 9]) * 0.5;
        const arrival = (1 - along) * 0.075;
        const since = strike.age - arrival;
        // A dim leader, target-to-source return, full-channel flash, long hot afterimage.
        const gain =
          since < 0 ? 0.1 : strike.age < 0.15 ? 2.5 : Math.exp(-(strike.age - 0.15) * 3.7) * 1.8;
        output[i + 5] *= gain;
        output[i + 4] *= since >= 0 && since < 0.08 ? 1.4 : 1;
        this.projectInstance(output, i);
      }
    }
    for (const field of this.visible) {
      const local = output.subarray(count * 10, Math.min(output.length, (count + 1200) * 10));
      const written = field.simulation.writeInstances(local);
      // Keep the newest inward channel visibly electrical; the others carry mist.
      const arcSeed = field.pull && written ? local[6] : -1;
      for (let j = 0; j < written; j++) {
        const i = j * 10;
        local[i + 5] *= field.gain;
        if (field.pull) {
          // Shared simulated channels become soft current-carrying inward wisps.
          if (local[i + 7] === 2) local[i + 5] *= 0.2;
          else if (local[i + 6] === arcSeed) {
            local[i + 7] = 0;
            local[i + 5] *= 1.2;
          } else {
            local[i + 7] = 3;
            local[i + 4] *= 3.8;
          }
        }
        this.projectInstance(local, i);
      }
      count += written;
    }
    return count - offset;
  }
  private projectInstance(output: Float32Array, i: number) {
    for (const k of [0, 2]) {
      output[i + k] = this.cameraOrigin.x + output[i + k] * this.cameraScale;
      output[i + k + 1] = this.cameraOrigin.y + output[i + k + 1] * this.cameraScale;
    }
    output[i + 4] *= this.cameraScale;
    // Retained strike distances are normalized for return timing, not shading texture.
    output[i + 8] *= this.cameraScale;
    output[i + 9] *= this.cameraScale;
  }
  draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dpr: number,
    time: number,
    dark: boolean,
    opacity = 1,
    project: (point: ElectricPoint) => ElectricPoint = (point) => point,
    scale = 1,
  ) {
    if (!this.active || this.failed || opacity <= 0) return;
    if (!this.gpu) {
      try {
        this.gpu = new WebGLElectricity();
      } catch {
        this.failed = true;
        return;
      }
    }
    this.cameraScale = scale;
    const origin = project({ x: 0, y: 0 });
    this.cameraOrigin = origin;
    this.gpu.resize(width, height, dpr);
    this.gpu.render(this, time, {
      dark,
      exposure: dark ? 1.05 : 1.2,
      ...electricalWeaponPalette,
      noiseOrigin: [-origin.x / scale, -origin.y / scale],
      noiseScale: 1 / scale,
    });
    this.cameraOrigin = { x: 0, y: 0 };
    this.cameraScale = 1;
    ctx.save();
    ctx.globalAlpha *= opacity;
    recordDriveCount(
      'composited megapixels',
      (this.gpu.canvas.width * this.gpu.canvas.height) / 1e6,
    );
    ctx.drawImage(this.gpu.canvas, 0, 0, width, height);
    ctx.restore();
  }
  private release(id: string) {
    const fields = this.vehicles.get(id);
    if (!fields) return;
    for (const field of [fields.field, fields.charge, fields.arc, fields.halo])
      field?.simulation.dispose();
    this.vehicles.delete(id);
  }
  reset() {
    for (const id of this.vehicles.keys()) this.release(id);
    this.visible.length = 0;
    this.strikes.length = 0;
    this.volumes.length = 0;
    this.elapsed = 0;
  }
  dispose() {
    this.reset();
    this.gpu?.dispose();
    this.gpu = null;
  }
}
