import { Simulation, magnitude } from '@joy-ride/engine/simulation';
import type { VehiclePreset } from '@joy-ride/engine/vehicles';
import { vehiclePreviewInput } from './vehicle-preview-input';

/** Audio keeps its inertia while the visual preview can stop independently. */
export class VehiclePreviewAudioMotion {
  private readonly sim = new Simulation();
  private revSeconds = 0;

  constructor(preset: VehiclePreset) {
    this.reset(preset);
  }

  reset(preset: VehiclePreset) {
    this.revSeconds = 0;
    this.sim.setMode('car');
    this.sim.setPreset(preset);
    this.sim.barrier = false;
    this.sim.body.position = { x: 0, y: 0 };
    this.sim.body.velocity = { x: 0, y: 0 };
    this.sim.body.angle = 0;
    this.sim.body.spin = 0;
  }

  rev() {
    // A tap auditions the engine even when its audio graph is still starting.
    this.revSeconds = 0.25;
  }

  step(seconds: number, held: 'engine' | 'horn' | null, boosting = false, ready = true) {
    const revving = held === 'engine' || this.revSeconds > 0;
    const controls = vehiclePreviewInput(revving, false);
    if (boosting && revving && ready)
      this.sim.body.velocity.x += (24 - this.sim.body.velocity.x) * (1 - Math.exp(-seconds * 5));
    if (ready) {
      this.revSeconds = Math.max(0, this.revSeconds - seconds);
      this.sim.tick(controls, seconds);
    }
    const speedMps = magnitude(this.sim.body.velocity);
    return { controls, speedMps, active: revving || held === 'horn' || speedMps > 0.45 };
  }
}
