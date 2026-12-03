import { RoofRocket } from '../rendering/weapons/roof-rocket';
import { SideMachineGuns } from '../rendering/weapons/side-machine-guns';
import { SideFlamethrower } from '../rendering/weapons/side-flamethrower';

/** Weapon phases and projectiles belong to a vehicle; the renderer only draws them. */
export class VehicleWeapons {
  readonly rocket = new RoofRocket();
  readonly machineGuns = new SideMachineGuns();
  readonly flamethrower = new SideFlamethrower();

  reset() {
    this.rocket.reset();
    this.machineGuns.reset();
    this.flamethrower.reset();
  }

  stopFiring() {
    this.rocket.disarm();
  }

  captureState() {
    return {
      rocket: this.rocket.captureState(),
      machineGuns: this.machineGuns.captureState(),
      flamethrower: this.flamethrower.captureState(),
    };
  }

  restoreState(state: ReturnType<VehicleWeapons['captureState']>) {
    this.rocket.restoreState(state.rocket);
    this.machineGuns.restoreState(state.machineGuns);
    this.flamethrower.restoreState(state.flamethrower);
  }

  get managedBytes() {
    return (
      this.rocket.managedBytes + this.machineGuns.managedBytes + this.flamethrower.managedBytes
    );
  }
}
