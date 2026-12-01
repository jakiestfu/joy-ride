import { RoofRocket } from '../rendering/weapons/roof-rocket';
import { SideMachineGuns } from '../rendering/weapons/side-machine-guns';
import { SideFlamethrower } from '../rendering/weapons/side-flamethrower';
import { LightningWeapon } from './lightning';

/** Weapon phases and projectiles belong to a vehicle; the renderer only draws them. */
export class VehicleWeapons {
  readonly rocket = new RoofRocket();
  readonly machineGuns = new SideMachineGuns();
  readonly flamethrower = new SideFlamethrower();
  readonly lightning = new LightningWeapon();

  reset() {
    this.rocket.reset();
    this.machineGuns.reset();
    this.flamethrower.reset();
    this.lightning.reset();
  }

  stopFiring() {
    this.rocket.disarm();
    this.lightning.reset();
  }

  captureState() {
    return {
      rocket: this.rocket.captureState(),
      machineGuns: this.machineGuns.captureState(),
      flamethrower: this.flamethrower.captureState(),
      lightning: this.lightning.captureState(),
    };
  }

  restoreState(state: ReturnType<VehicleWeapons['captureState']>) {
    this.rocket.restoreState(state.rocket);
    this.machineGuns.restoreState(state.machineGuns);
    this.flamethrower.restoreState(state.flamethrower);
    if (state.lightning) this.lightning.restoreState(state.lightning);
    else this.lightning.reset();
  }

  get managedBytes() {
    return (
      this.rocket.managedBytes + this.machineGuns.managedBytes + this.flamethrower.managedBytes
    );
  }
}
