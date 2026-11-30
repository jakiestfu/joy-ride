import {
  clamp,
  plus,
  rotate,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import { flamethrowerProfile, type VehiclePreset } from '../../vehicle/presets';
import { drawSideWeaponMount, sideWeaponMuzzle, type SideWeaponSprite } from './side-weapon-mount';
import type { RocketSmoke } from './roof-rocket';

type Phase = 'closed' | 'opening' | 'active' | 'closing';
type FlameJet = {
  point: Vec2;
  velocity: Vec2;
  traveled: number;
  range: number;
  speed: number;
  width: number;
};
const openSeconds = 0.22;
const closeSeconds = 0.24;
const emissionInterval = 1 / 45;

/** Twin nozzles emit moving fuel jets and report their actual collision points. */
export class SideFlamethrower {
  private phase: Phase = 'closed';
  private phaseTime = 0;
  private emitting = false;
  private presetId: string | null = null;
  private fireClock = 0;
  private jets: FlameJet[] = [];

  captureState() {
    return cloneState({
      phase: this.phase,
      phaseTime: this.phaseTime,
      emitting: this.emitting,
      presetId: this.presetId,
      fireClock: this.fireClock,
      jets: this.jets,
    });
  }
  restoreState(state: ReturnType<SideFlamethrower['captureState']>) {
    const restored = cloneState(state);
    this.phase = restored.phase;
    this.phaseTime = restored.phaseTime;
    this.emitting = restored.emitting;
    this.presetId = restored.presetId;
    this.fireClock = restored.fireClock;
    this.jets = restored.jets;
  }

  get state() {
    return this.phase;
  }
  get firing() {
    return this.emitting;
  }
  get openAmount() {
    return this.open;
  }
  get managedBytes() {
    return this.jets.length * 64;
  }
  reset() {
    this.phase = 'closed';
    this.phaseTime = 0;
    this.emitting = false;
    this.presetId = null;
    this.fireClock = 0;
    this.jets = [];
  }

  step(
    dt: number,
    sim: Simulation,
    emitSmoke: (smoke: RocketSmoke) => void,
    contact?: (from: Vec2, to: Vec2, radiusM: number, seconds: number) => Vec2 | null | void,
    emitFire?: (from: Vec2, to: Vec2, widthM: number, velocity: Vec2, progress: number) => void,
  ) {
    if (sim.mode !== 'car') {
      if (this.phase !== 'closed' || this.jets.length) this.reset();
      return;
    }
    if (this.presetId && this.presetId !== sim.car.preset.id) this.reset();
    const pressed = !!sim.lastInput.flamethrower;
    const profile = flamethrowerProfile(sim.car.preset);
    if (pressed && (this.phase === 'closed' || this.phase === 'closing')) {
      this.presetId = sim.car.preset.id;
      const openness = this.open;
      this.phase = 'opening';
      this.phaseTime = openness * openSeconds;
    } else if (!pressed && (this.phase === 'opening' || this.phase === 'active')) {
      const openness = this.open;
      this.phase = 'closing';
      this.phaseTime = (1 - openness) * closeSeconds;
    }
    this.phaseTime += dt;
    if (this.phase === 'opening' && this.phaseTime >= openSeconds) {
      this.phase = 'active';
      this.phaseTime = 0;
      this.fireClock = emissionInterval;
    }
    this.emitting = this.phase === 'active' && pressed;
    if (this.phase === 'closing' && this.phaseTime >= closeSeconds) {
      this.phase = 'closed';
      this.phaseTime = 0;
    }
    if (this.emitting) {
      const forward = rotate(v(1, 0), sim.body.angle);
      const speed = profile.rangeM / 0.3;
      this.fireClock += dt;
      while (this.fireClock >= emissionInterval) {
        this.fireClock -= emissionInterval;
        for (const side of [-1, 1]) {
          const point = sim.body.world(sideWeaponMuzzle(sim.car.preset, side));
          this.jets.push({
            point,
            velocity: plus(times(forward, speed), times(sim.body.velocity, 0.25)),
            traveled: 0,
            range: profile.rangeM,
            speed,
            width: profile.jetWidthM * profile.flowRate,
          });
        }
      }
      for (const side of [-1, 1]) {
        const muzzle = sim.body.world(sideWeaponMuzzle(sim.car.preset, side));
        emitSmoke({
          point: plus(muzzle, times(forward, 0.06)),
          flow: times(forward, 5.5),
          amount: dt * profile.smokePerSecond * profile.flowRate * 0.38,
          radiusM: 0.12,
        });
      }
    }
    const live: FlameJet[] = [];
    for (const jet of this.jets) {
      const travel = Math.min(jet.range - jet.traveled, jet.speed * dt);
      const from = jet.point;
      const proposed = plus(from, times(jet.velocity, travel / jet.speed));
      const progress = (jet.traveled + travel) / jet.range;
      const width = jet.width * (0.65 + 1.45 * progress);
      const impact = contact?.(
        from,
        proposed,
        Math.max(0.3, width * 1.25),
        emissionInterval * profile.flowRate,
      );
      const to = impact ?? proposed;
      jet.point = to;
      jet.traveled += travel;
      emitFire?.(from, to, width, jet.velocity, progress);
      if (progress > 0.62 || impact)
        emitSmoke({
          point: to,
          flow: times(jet.velocity, 0.42),
          amount: dt * profile.smokePerSecond * profile.flowRate * (impact ? 0.42 : 0.18),
          radiusM: Math.max(0.11, width * 0.48),
        });
      if (impact) emitFire?.(to, to, width * 1.35, jet.velocity, progress);
      else if (jet.traveled + 1e-6 < jet.range) live.push(jet);
    }
    this.jets = live;
  }

  private get open() {
    if (this.phase === 'closed') return 0;
    if (this.phase === 'opening') return clamp(this.phaseTime / openSeconds, 0, 1);
    if (this.phase === 'closing') return 1 - clamp(this.phaseTime / closeSeconds, 0, 1);
    return 1;
  }

  drawMount(
    context: CanvasRenderingContext2D,
    center: Vec2,
    angle: number,
    preset: VehiclePreset,
    zoom: number,
    opacity = 1,
    sprite?: SideWeaponSprite,
  ) {
    drawSideWeaponMount(
      context,
      center,
      angle,
      preset,
      zoom,
      this.open,
      'flame',
      this.phase === 'active' ? 0.8 : 0,
      opacity,
      sprite,
    );
  }
}
import { cloneState } from '../../state/clone-state';
