import {
  clamp,
  plus,
  rotate,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import { machineGunProfile, type VehiclePreset } from '../../vehicle/presets';
import { drawSideWeaponMount, sideWeaponMuzzle, type SideWeaponSprite } from './side-weapon-mount';

type Phase = 'closed' | 'opening' | 'active' | 'closing';
type Bullet = { position: Vec2; velocity: Vec2; age: number };

const openSeconds = 0.22;
const closeSeconds = 0.24;

/** The panels reveal the guns while held; only an open, held mount fires. */
export class SideMachineGuns {
  private phase: Phase = 'closed';
  private phaseTime = 0;
  private shotClock = 0;
  private flashAge = Infinity;
  private presetId: string | null = null;
  private bullets: Bullet[] = [];

  captureState() {
    return cloneState({
      phase: this.phase,
      phaseTime: this.phaseTime,
      shotClock: this.shotClock,
      flashAge: this.flashAge,
      presetId: this.presetId,
      bullets: this.bullets,
    });
  }
  restoreState(state: ReturnType<SideMachineGuns['captureState']>) {
    const restored = cloneState(state);
    this.phase = restored.phase;
    this.phaseTime = restored.phaseTime;
    this.shotClock = restored.shotClock;
    this.flashAge = restored.flashAge;
    this.presetId = restored.presetId;
    this.bullets = restored.bullets;
  }

  get state() {
    return this.phase;
  }
  get openAmount() {
    return this.open;
  }
  get projectileCount() {
    return this.bullets.length;
  }
  get managedBytes() {
    return this.bullets.length * 56;
  }
  reset() {
    this.phase = 'closed';
    this.phaseTime = 0;
    this.shotClock = 0;
    this.flashAge = Infinity;
    this.presetId = null;
    this.bullets = [];
  }

  step(
    dt: number,
    sim: Simulation,
    collide?: (from: Vec2, to: Vec2, radiusM: number) => Vec2 | null,
    onShot?: () => void,
    onImpact?: (point: Vec2, velocity: Vec2) => void,
  ) {
    if (sim.mode !== 'car') {
      this.reset();
      return;
    }
    if (this.presetId && this.presetId !== sim.car.preset.id) this.reset();
    const profile = machineGunProfile(sim.car.preset);
    const pressed = !!sim.lastInput.machineGun;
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
    this.flashAge += dt;

    if (this.phase === 'opening' && this.phaseTime >= openSeconds) {
      this.phase = 'active';
      this.phaseTime = 0;
      this.shotClock = 1 / profile.roundsPerSecond;
    }
    if (this.phase === 'active') {
      if (pressed) {
        const interval = 1 / Math.max(1, profile.roundsPerSecond);
        this.shotClock += dt;
        for (let i = 0; this.shotClock >= interval && i < 4; i++) {
          this.shotClock -= interval;
          this.fire(sim);
          onShot?.();
        }
      }
    } else if (this.phase === 'closing' && this.phaseTime >= closeSeconds) {
      this.phase = 'closed';
      this.phaseTime = 0;
    }

    const radiusM = 0.075;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];
      const previous = bullet.position;
      const next = plus(previous, times(bullet.velocity, dt));
      const contact = collide?.(previous, next, radiusM);
      bullet.age += dt;
      if (contact || bullet.age >= profile.bulletLifetimeSeconds) {
        if (contact) onImpact?.(contact, bullet.velocity);
        this.bullets.splice(i, 1);
      } else bullet.position = next;
    }
  }

  private fire(sim: Simulation) {
    const profile = machineGunProfile(sim.car.preset);
    const forward = rotate(v(1, 0), sim.body.angle);
    for (const side of [-1, 1]) {
      const position = sim.body.world(sideWeaponMuzzle(sim.car.preset, side));
      const velocity = plus(times(forward, profile.bulletSpeedMps), sim.body.velocityAt(position));
      this.bullets.push({ position, velocity, age: 0 });
    }
    this.flashAge = 0;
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
      'gun',
      Math.max(0, 1 - this.flashAge / 0.075),
      opacity,
      sprite,
    );
  }

  drawProjectiles(
    context: CanvasRenderingContext2D,
    project: (point: Vec2) => Vec2,
    zoom: number,
    opacity = 1,
  ) {
    context.save();
    context.lineCap = 'round';
    for (const bullet of this.bullets) {
      const head = project(bullet.position);
      const speed = Math.hypot(bullet.velocity.x, bullet.velocity.y);
      const tail = project(
        plus(bullet.position, times(bullet.velocity, -0.75 / Math.max(1, speed))),
      );
      // A brief exposure streak, not a thick outlined capsule. The actual bullet
      // position/velocity still drives both ends of the same swept projectile.
      const trail = context.createLinearGradient(tail.x, tail.y, head.x, head.y);
      trail.addColorStop(0, 'rgba(224,153,63,0)');
      trail.addColorStop(0.7, 'rgba(224,153,63,.25)');
      trail.addColorStop(1, 'rgba(255,225,157,.7)');
      context.globalAlpha = opacity;
      context.strokeStyle = trail;
      context.lineWidth = Math.max(0.65, zoom * 0.025);
      context.beginPath();
      context.moveTo(tail.x, tail.y);
      context.lineTo(head.x, head.y);
      context.stroke();
      const core = project(
        plus(bullet.position, times(bullet.velocity, -0.09 / Math.max(1, speed))),
      );
      context.strokeStyle = '#fff6d7';
      context.lineWidth = Math.max(0.55, zoom * 0.018);
      context.beginPath();
      context.moveTo(core.x, core.y);
      context.lineTo(head.x, head.y);
      context.stroke();
    }
    context.restore();
  }
}
import { cloneState } from '../../state/clone-state';
