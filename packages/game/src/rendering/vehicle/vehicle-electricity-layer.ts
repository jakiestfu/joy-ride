import { v, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { lightningRangeM } from '../../vehicle/lightning';
import { attractorRadiusM } from '../../physics/zones/attractor';
import { ElectricalEffects, type ElectricalVehicleFrame } from '../weapons/electrical-effects';
import type { RenderCamera } from '../scene/render-camera';
import type { ScreenShake } from '../scene/screen-shake';
import type { Sparks } from '../weapons/sparks';

/** Adapts vehicle electricity to one effects field; simulation and drawing stay separate. */
export class VehicleElectricityLayer {
  private readonly effects = new ElectricalEffects();
  private clock = 0;

  constructor(private readonly camera: RenderCamera) {}

  step(
    vehicle: VehicleEntity,
    companions: readonly VehicleEntity[],
    dt: number,
    sparks: Sparks,
    shake: ScreenShake,
  ) {
    this.clock += dt;
    if (this.clock < 1 / 60) return;
    const elapsed = Math.min(0.05, this.clock);
    this.clock = Math.max(0, this.clock - 1 / 60);
    const frames: ElectricalVehicleFrame[] = [];
    for (const source of [vehicle, ...companions]) {
      const state = source.sim;
      if (state.mode !== 'car' || state.car.explodedAt !== null || source.isGhost) continue;
      const lightning = source.weapons.lightning.visual;
      const electrified = state.car.statusEffects.remaining('electrified') > 0;
      if (!source.controls.attractor && lightning.phase === 'idle' && !electrified) continue;
      const center = this.camera.screen(state.body.position);
      const extent =
        Math.max(
          attractorRadiusM,
          lightningRangeM(state.car.preset, this.camera.width, this.camera.documentScale()),
        ) * this.camera.zoom;
      if (
        center.x < -extent ||
        center.x > this.camera.width + extent ||
        center.y < -extent ||
        center.y > this.camera.height + extent
      )
        continue;
      frames.push({
        id: source.id,
        center: this.camera.documentPoint(state.body.position),
        angle: -state.body.angle,
        pixelsPerMetre: this.camera.documentScale(),
        lengthM: state.car.preset.geometry.lengthM,
        widthM: state.car.preset.geometry.widthM,
        attractor: !!source.controls.attractor && !state.paused,
        attractorRadiusM,
        electrified,
        lightning,
      });
    }
    this.effects.step(
      vehicle.sim.paused ? 0 : elapsed,
      frames,
      (point, direction, strength) =>
        sparks.electric(
          this.camera.particlePoint(this.camera.worldFromDocument(point)),
          this.camera.pixelSpace
            ? direction
            : v(
                direction.x / this.camera.documentScale(),
                -direction.y / this.camera.documentScale(),
              ),
          strength,
        ),
      () => shake.trigger('lightning', 1, performance.now()),
    );
  }

  draw(context: CanvasRenderingContext2D, time: number, dark: boolean, opacity: number) {
    this.effects.draw(
      context,
      this.camera.width,
      this.camera.height,
      this.camera.dpr,
      time / 1000,
      dark,
      opacity,
      (point: Vec2) => this.camera.screen(this.camera.worldFromDocument(point)),
      this.camera.zoom / this.camera.documentScale(),
    );
  }

  reset() {
    this.clock = 0;
    this.effects.reset();
  }

  dispose() {
    this.effects.dispose();
  }
}
