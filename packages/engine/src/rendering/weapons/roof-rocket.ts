import {
  clamp,
  dot,
  plus,
  rotate,
  times,
  v,
  type Vec2,
  type Simulation,
} from '../../vehicle/simulation';
import { rocketProfile, type VehiclePreset } from '../../vehicle/presets';
import { drawWeaponArtwork, warmWeaponArtwork } from './weapon-artwork';
import type { SideWeaponSprite } from './side-weapon-mount';

type Phase = 'idle' | 'opening' | 'raising' | 'igniting' | 'flying' | 'closing';
type RocketFlight = {
  position: Vec2;
  angle: number;
  speedMps: number;
  distanceM: number;
  age: number;
};
export type RocketSmoke = { point: Vec2; flow: Vec2; amount: number; radiusM: number };
export type RocketJet = { from: Vec2; to: Vec2; flow: Vec2; widthM: number; intensity: number };

const duration = { opening: 0.32, raising: 0.52, igniting: 0.48, closing: 0.36 } as const;

/** Roof launcher with swept scene impacts and GPU jet emission points. */
export class RoofRocket {
  /** Editor inspection opens the actual hatch without arming a projectile. */
  previewOpen = false;
  private inspecting = false;
  private phase: Phase = 'idle';
  private elapsed = 0;
  private held = false;
  private presetId: string | null = null;
  private flights: RocketFlight[] = [];
  private launchClock = 0;
  private queuedShots = 0;
  private launches = 0;
  private ignitionDuration: number = duration.igniting;

  captureState() {
    return cloneState({
      previewOpen: this.previewOpen,
      inspecting: this.inspecting,
      phase: this.phase,
      elapsed: this.elapsed,
      held: this.held,
      presetId: this.presetId,
      flights: this.flights,
      launchClock: this.launchClock,
      queuedShots: this.queuedShots,
      launches: this.launches,
      ignitionDuration: this.ignitionDuration,
    });
  }
  restoreState(state: ReturnType<RoofRocket['captureState']>) {
    const restored = cloneState(state);
    this.previewOpen = restored.previewOpen;
    this.inspecting = restored.inspecting;
    this.phase = restored.phase;
    this.elapsed = restored.elapsed;
    this.held = restored.held;
    this.presetId = restored.presetId;
    this.flights = restored.flights;
    this.launchClock = restored.launchClock;
    this.queuedShots = restored.queuedShots;
    this.launches = restored.launches;
    this.ignitionDuration = restored.ignitionDuration;
  }

  get state() {
    return this.phase;
  }
  get projectile() {
    const flight = this.flights[0];
    return flight ? { ...flight, position: { ...flight.position } } : null;
  }
  get projectileCount() {
    return this.flights.length;
  }
  get managedBytes() {
    return this.flights.length * 64;
  }
  get launchCount() {
    return this.launches;
  }
  reset() {
    this.previewOpen = false;
    this.inspecting = false;
    this.phase = 'idle';
    this.elapsed = 0;
    this.held = false;
    this.flights = [];
    this.launchClock = 0;
    this.queuedShots = 0;
    this.launches = 0;
    this.ignitionDuration = duration.igniting;
    this.presetId = null;
  }

  /** Cancel a pending launch while allowing rockets already in flight to finish. */
  disarm() {
    this.held = false;
    this.queuedShots = 0;
    if (this.phase === 'opening' || this.phase === 'raising' || this.phase === 'igniting')
      this.transition('closing');
  }

  private transition(phase: Phase) {
    this.phase = phase;
    this.elapsed = 0;
  }

  step(
    dt: number,
    sim: Simulation,
    emitSmoke: (smoke: RocketSmoke) => void,
    collide?: (from: Vec2, to: Vec2, radiusM: number) => Vec2 | null,
    emitJet?: (jet: RocketJet) => void,
    onLaunch?: (point: Vec2) => void,
    onImpact?: (point: Vec2) => void,
    onIgnite?: (point: Vec2) => void,
  ) {
    if (sim.mode !== 'car') {
      this.reset();
      return;
    }
    if (this.presetId && this.presetId !== sim.car.preset.id) this.reset();
    if (this.previewOpen) {
      this.inspecting = true;
      this.presetId = sim.car.preset.id;
      if (this.phase === 'idle' || this.phase === 'closing') this.transition('opening');
      this.elapsed += dt;
      if (this.phase === 'opening' && this.elapsed >= duration.opening) this.transition('raising');
      if (this.phase === 'raising') this.elapsed = Math.min(this.elapsed, duration.raising);
      return;
    }
    if (this.inspecting) {
      this.inspecting = false;
      this.transition('closing');
    }
    const pressed = !!sim.lastInput.rocket;
    if (pressed && !this.held) {
      this.queuedShots++;
      if (this.phase === 'idle' || this.phase === 'closing') {
        this.presetId = sim.car.preset.id;
        this.transition('opening');
      }
    }
    this.held = pressed;
    const profile = rocketProfile(sim.car.preset);
    if (this.phase === 'idle' && !this.flights.length) return;
    this.elapsed += dt;
    this.launchClock += dt;
    const mount = sim.car.preset.roofRocket;
    const lengthM = Math.max(1.05, mount.sizeM * 1.12);
    if (this.phase === 'opening' && this.elapsed >= duration.opening) this.transition('raising');
    else if (this.phase === 'raising' && this.elapsed >= duration.raising) {
      this.ignitionDuration = duration.igniting;
      this.transition('igniting');
      onIgnite?.(sim.body.world(v(mount.xM, mount.yM)));
    } else if (this.phase === 'igniting' && this.elapsed >= this.ignitionDuration) {
      const forward = rotate(v(1, 0), sim.body.angle);
      const position = sim.body.world(v(mount.xM, mount.yM));
      this.flights.push({
        position,
        angle: sim.body.angle,
        speedMps: profile.launchSpeedMps + Math.max(0, dot(sim.body.velocity, forward)),
        distanceM: 0,
        age: 0,
      });
      this.launches++;
      onLaunch?.(position);
      this.queuedShots = Math.max(0, this.queuedShots - 1);
      this.launchClock = 0;
      this.transition('flying');
    } else if (this.phase === 'closing' && this.elapsed >= duration.closing)
      this.transition('idle');
    if (this.phase === 'igniting') {
      const intensity = clamp(this.elapsed / Math.min(0.27, this.ignitionDuration * 0.65), 0, 0.9);
      const backward = rotate(v(-1, 0), sim.body.angle);
      const point = sim.body.world(v(mount.xM - lengthM * 0.52, mount.yM));
      emitSmoke({ point, flow: times(backward, 3.5), amount: dt * 14 * intensity, radiusM: 0.2 });
      emitJet?.({
        from: point,
        to: point,
        flow: times(backward, 12),
        widthM: 0.16,
        intensity: intensity * 0.75,
      });
    }
    if (this.phase === 'flying') {
      if (!pressed && this.queuedShots === 0) this.transition('closing');
      else if (
        this.launchClock >=
        Math.max(
          0,
          1 / profile.roundsPerSecond - Math.min(duration.igniting, 0.7 / profile.roundsPerSecond),
        )
      ) {
        this.ignitionDuration = Math.min(duration.igniting, 0.7 / profile.roundsPerSecond);
        this.transition('igniting');
        onIgnite?.(sim.body.world(v(mount.xM, mount.yM)));
      }
    }
    for (let index = this.flights.length - 1; index >= 0; index--) {
      const rocket = this.flights[index];
      const forward = rotate(v(1, 0), rocket.angle);
      rocket.speedMps = Math.min(
        profile.maxSpeedMps,
        rocket.speedMps + profile.accelerationMps2 * dt,
      );
      const travel = rocket.speedMps * dt;
      const previous = rocket.position;
      const next = plus(previous, times(forward, travel));
      const contact = collide?.(previous, next, mount.sizeM * 0.18);
      rocket.position = contact ?? next;
      rocket.distanceM += travel;
      rocket.age += dt;
      const nozzle = plus(rocket.position, times(forward, -lengthM * 0.53));
      const previousNozzle = plus(previous, times(forward, -lengthM * 0.53));
      emitSmoke({
        point: nozzle,
        flow: times(forward, -5),
        amount: dt * profile.smokePerSecond,
        radiusM: 0.2,
      });
      emitJet?.({
        from: previousNozzle,
        to: nozzle,
        flow: times(forward, -18),
        widthM: 0.13,
        intensity: 0.9,
      });
      if (contact) {
        onImpact?.(contact);
        for (let i = 0; i < 7; i++) {
          const direction = rotate(v(1, 0), (i * Math.PI * 2) / 7);
          emitSmoke({ point: contact, flow: times(direction, 5.5), amount: 0.18, radiusM: 0.22 });
        }
        this.flights.splice(index, 1);
      } else if (rocket.age >= profile.lifetimeSeconds || rocket.distanceM > 100)
        this.flights.splice(index, 1);
    }
    if (this.phase === 'closing' && this.elapsed >= duration.closing) this.transition('idle');
  }

  private get open() {
    if (this.phase === 'idle') return 0;
    if (this.phase === 'opening') return clamp(this.elapsed / duration.opening, 0, 1);
    if (this.phase === 'closing') return 1 - clamp(this.elapsed / duration.closing, 0, 1);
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
    const open = this.open;
    if (open <= 0) return;
    warmWeaponArtwork();
    const mount = preset.roofRocket;
    const size = mount.sizeM * zoom;
    const progress = open * open * (3 - 2 * open);
    context.save();
    context.translate(center.x, center.y);
    context.rotate(-angle);
    context.translate(mount.xM * zoom, -mount.yM * zoom);
    context.globalAlpha *= opacity;
    // A recessed cassette with two longitudinal guide rails, under the actual roof skin.
    const cavity = context.createLinearGradient(0, -size / 2, 0, size / 2);
    cavity.addColorStop(0, '#11171b');
    cavity.addColorStop(0.45, '#030609');
    cavity.addColorStop(1, '#222a2e');
    context.fillStyle = cavity;
    context.beginPath();
    context.roundRect(-size / 2, -size / 2, size, size, size * 0.06);
    context.fill();
    context.strokeStyle = '#525c62';
    context.lineWidth = Math.max(0.45, zoom * 0.018);
    context.stroke();
    for (const side of [-1, 1]) {
      context.fillStyle = '#687279';
      context.fillRect(-size * 0.42, side * size * 0.2, size * 0.84, size * 0.035);
      context.fillStyle = '#161d22';
      context.fillRect(-size * 0.34, -size * 0.28, size * 0.065, size * 0.56);
      // Fold the roof skin nearly edge-on instead of extending two flat wings.
      const panelHeight = size * 0.5 * (1 - progress * 0.78);
      const offset = side * (size * 0.25 + progress * size * 0.22);
      context.save();
      context.translate(0, offset);
      context.shadowColor = 'rgba(0,0,0,.55)';
      context.shadowBlur = size * 0.08;
      context.shadowOffsetY = size * 0.035;
      context.fillStyle = mount.panelColor;
      context.beginPath();
      context.roundRect(-size / 2, -panelHeight / 2, size, panelHeight, size * 0.035);
      context.fill();
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
      if (sprite) {
        context.save();
        context.clip();
        const sourceX =
          sprite.source.x +
          ((mount.xM - mount.sizeM / 2 + sprite.lengthM / 2) / sprite.lengthM) *
            sprite.source.width;
        const sourceY =
          sprite.source.y +
          ((-mount.yM + (side < 0 ? -mount.sizeM / 2 : 0) + sprite.widthM / 2) / sprite.widthM) *
            sprite.source.height;
        context.drawImage(
          sprite.image,
          sourceX,
          sourceY,
          (mount.sizeM / sprite.lengthM) * sprite.source.width,
          (mount.sizeM / 2 / sprite.widthM) * sprite.source.height,
          -size / 2,
          -panelHeight / 2,
          size,
          panelHeight,
        );
        context.restore();
      }
      context.strokeStyle = 'rgba(8,13,17,.7)';
      context.lineWidth = Math.max(0.45, zoom * 0.018);
      context.stroke();
      context.restore();
    }
    if (this.phase === 'raising' || this.phase === 'igniting') {
      const lift = this.phase === 'igniting' ? 1 : clamp(this.elapsed / duration.raising, 0, 1);
      context.save();
      context.globalAlpha *= lift;
      context.scale(0.35 + lift * 0.65, 0.35 + lift * 0.65);
      this.drawBody(context, Math.max(1.05, mount.sizeM * 1.12) * zoom, 1);
      context.restore();
    }
    context.restore();
  }

  drawFlight(
    context: CanvasRenderingContext2D,
    project: (point: Vec2) => Vec2,
    preset: VehiclePreset,
    zoom: number,
    opacity = 1,
  ) {
    for (const flight of this.flights) {
      const point = project(flight.position);
      context.save();
      context.translate(point.x, point.y);
      context.rotate(-flight.angle);
      context.globalAlpha = opacity;
      this.drawBody(context, Math.max(1.05, preset.roofRocket.sizeM * 1.12) * zoom, 1);
      context.restore();
    }
  }

  private drawBody(context: CanvasRenderingContext2D, length: number, brightness: number) {
    context.save();
    context.globalAlpha *= brightness;
    context.shadowColor = 'rgba(0,0,0,.5)';
    context.shadowBlur = length * 0.055;
    context.shadowOffsetY = length * 0.025;
    // Tail/nozzle and nose stay at ±.53, matching the simulation's exhaust anchor.
    if (!drawWeaponArtwork(context, 'rocket', -length * 0.53, 0, length * 1.06)) {
      const metal = context.createLinearGradient(0, -length * 0.045, 0, length * 0.045);
      metal.addColorStop(0, '#3b454d');
      metal.addColorStop(0.35, '#d8dddc');
      metal.addColorStop(1, '#3e484f');
      context.fillStyle = metal;
      context.beginPath();
      context.moveTo(-length * 0.53, -length * 0.045);
      context.lineTo(length * 0.3, -length * 0.045);
      context.lineTo(length * 0.53, 0);
      context.lineTo(length * 0.3, length * 0.045);
      context.lineTo(-length * 0.53, length * 0.045);
      context.closePath();
      context.fill();
      context.fillStyle = '#30383e';
      for (const side of [-1, 1]) {
        context.beginPath();
        context.moveTo(-length * 0.48, side * length * 0.12);
        context.lineTo(-length * 0.22, side * length * 0.04);
        context.lineTo(-length * 0.44, side * length * 0.04);
        context.closePath();
        context.fill();
      }
    }
    context.restore();
  }
}
import { cloneState } from '../../state/clone-state';
