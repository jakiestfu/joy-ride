import { createActor, setup } from 'xstate';
import { vehicleCombustionConfig, type CombustibleStage } from '../physics/combustion/combustible';
import { VehicleDamage } from '../physics/vehicle/vehicle-damage';
import { VehiclePickupEffect } from './pickup-effect';
import { TirePaint } from '../rendering/marks/tire-paint';
import { VehicleWeapons } from './vehicle-weapons';
import { lightningProfile } from './lightning';
import { type Controls, type Simulation, type Vec2 } from './simulation';
import { filterVehicleToolControls, numberedVehicleSlots, type VehicleToolPolicy } from './tools';
import {
  defaultVehicleSlots,
  normalizeVehicleSlots,
  slotNumber,
  type LiquidEmission,
  type SlotNumber,
  type VehicleSlots,
} from './slots';

const copyControls = (controls: Controls): Controls => ({
  ...controls,
  slots: controls.slots ? [...controls.slots] : undefined,
  slotPresses: controls.slotPresses ? [...controls.slotPresses] : undefined,
});

const lifecycleMachine = setup({
  types: { events: {} as { type: 'DESTROYED' } | { type: 'RESPAWNED' } },
}).createMachine({
  id: 'vehicleLifecycle',
  initial: 'drivable',
  states: {
    drivable: { on: { DESTROYED: 'destroyed' } },
    destroyed: { on: { RESPAWNED: 'drivable' } },
  },
});

export type VehicleControlSource = 'player' | 'scripted';
export type VehicleBurnFrame = {
  stage: CombustibleStage;
  health: number;
  maxHealth: number;
  key: object;
  burnOriginLocal: Vec2;
  blastAge: number;
  explosionStarted: boolean;
  blastPulse: boolean;
};

/** Per-vehicle mutable state. The world owns shared contacts, effects and audio. */
export class VehicleEntity {
  readonly damage = new VehicleDamage();
  readonly weapons = new VehicleWeapons();
  readonly tirePaint = new TirePaint();
  readonly pickupEffect = new VehiclePickupEffect();
  private lifecycle = createActor(lifecycleMachine).start();
  controls: Controls = { throttle: 0, steer: 0, action: false };
  controlSource: VehicleControlSource = 'player';
  label = '';
  appearance: 'auto' | 'light' | 'dark' = 'auto';
  private slotConfiguration: Readonly<VehicleSlots> = defaultVehicleSlots;
  private toolPolicy: VehicleToolPolicy = {};
  private numberedSlots = numberedVehicleSlots(defaultVehicleSlots);
  private slotHeld = new Set<SlotNumber>();
  private slotPulses = new Set<SlotNumber>();
  private slotPresses = new Set<SlotNumber>();
  private blockedSlots = new Set<SlotNumber>();
  private disposed = false;
  private previousSlotInput = new Set<SlotNumber>();
  private activeEmitters: {
    slot: SlotNumber;
    liquid: string;
    pulse: boolean;
    rate: number;
    amount: number;
  }[] = [];

  get slots(): Readonly<VehicleSlots> {
    return this.slotConfiguration;
  }

  set slots(configuration: VehicleSlots) {
    if (this.disposed) throw new Error('Vehicle is disposed.');
    const next = normalizeVehicleSlots(configuration);
    this.clearSlotInput();
    this.slotConfiguration = next;
    this.numberedSlots = numberedVehicleSlots(next, this.toolPolicy);
  }

  /** Read the already-resolved emissions after tool policy filtering. */
  liquidEmissions(seconds: number): readonly LiquidEmission[] {
    if (!this.sim.lastInput.eject || this.isGhost || this.lifecycleState !== 'drivable') return [];
    return this.activeEmitters
      .map(({ slot, liquid, pulse, rate, amount }) => ({
        slot,
        liquid,
        amount: pulse ? amount : Math.max(0, seconds) * rate,
      }))
      .filter((emission) => emission.amount > 0);
  }

  useSlot(slot: number) {
    const number = slotNumber(slot);
    if (this.disposed || !this.numberedSlots[number - 1] || this.lifecycleState !== 'drivable')
      return false;
    this.slotPulses.add(number);
    return true;
  }

  startSlot(slot: number) {
    const number = slotNumber(slot);
    if (this.disposed || !this.numberedSlots[number - 1] || this.lifecycleState !== 'drivable')
      return false;
    if (!this.slotHeld.has(number)) this.slotPresses.add(number);
    this.slotHeld.add(number);
    return true;
  }

  stopSlot(slot: number) {
    this.slotHeld.delete(slotNumber(slot));
  }

  private clearSlotInput() {
    this.slotHeld.clear();
    this.slotPulses.clear();
    this.slotPresses.clear();
    this.blockedSlots.clear();
    this.previousSlotInput.clear();
    this.activeEmitters = [];
  }

  private resolveSlots(input: Controls): Controls {
    const physicalHeld = new Set((input.slots ?? []).map(slotNumber));
    const physicalPresses = new Set((input.slotPresses ?? []).map(slotNumber));
    for (const number of this.blockedSlots) {
      if (!physicalHeld.has(number) && !physicalPresses.has(number))
        this.blockedSlots.delete(number);
      else {
        physicalHeld.delete(number);
        physicalPresses.delete(number);
      }
    }
    const held = new Set<SlotNumber>([...this.slotHeld, ...physicalHeld]);
    const presses = new Set<SlotNumber>([...this.slotPresses, ...physicalPresses]);
    const resolved = copyControls(input);
    this.activeEmitters = [];
    for (const { number, slot: configured } of this.numberedSlots) {
      const rising = held.has(number) && !this.previousSlotInput.has(number);
      const pulse =
        this.slotPulses.has(number) ||
        (configured.activation === 'tap'
          ? rising || presses.has(number)
          : presses.has(number) && !held.has(number));
      const active = pulse || (configured.activation !== 'tap' && held.has(number));
      if (!active) continue;
      if (configured.action === 'eject') {
        resolved.eject = true;
        this.activeEmitters.push({
          slot: number,
          liquid: configured.liquid,
          pulse,
          rate: configured.rate ?? 6,
          amount: configured.amount ?? 0.65,
        });
      } else resolved[configured.action] = true;
    }
    // Direct semantic input can use the first configured liquid emitter, while raw
    // numbered input always chooses its own slot and never leaks default actions.
    if (input.eject && !this.activeEmitters.length)
      for (const { number, slot: configured } of this.numberedSlots) {
        if (configured.action === 'eject') {
          this.activeEmitters.push({
            slot: number,
            liquid: configured.liquid,
            pulse: false,
            rate: configured.rate ?? 6,
            amount: configured.amount ?? 0.65,
          });
          break;
        }
      }
    this.previousSlotInput = held;
    return resolved;
  }

  constructor(
    readonly id: string,
    readonly sim: Simulation,
  ) {}

  get lifecycleState() {
    return this.lifecycle.getSnapshot().value;
  }

  /** Held, per-vehicle phasing state; the world applies it to every contact system. */
  get isGhost() {
    return this.sim.mode === 'car' && this.lifecycleState === 'drivable' && !!this.controls.ghost;
  }

  setControls(controls: Controls, source: VehicleControlSource, policy: VehicleToolPolicy = {}) {
    if (policy.toolsEnabled !== this.toolPolicy.toolsEnabled) {
      const numbered = numberedVehicleSlots(this.slotConfiguration, policy);
      if (
        numbered.length !== this.numberedSlots.length ||
        numbered.some(({ source }, index) => source !== this.numberedSlots[index].source)
      ) {
        this.clearSlotInput();
        for (const number of [...(controls.slots ?? []), ...(controls.slotPresses ?? [])])
          this.blockedSlots.add(slotNumber(number));
      }
      this.toolPolicy = policy;
      this.numberedSlots = numbered;
    }
    this.controls = filterVehicleToolControls(this.resolveSlots(controls), policy.toolsEnabled);
    this.controlSource = source;
  }

  step(seconds: number, rpm: number | null | undefined, manualMoved = false) {
    this.pickupEffect.step(seconds);
    if (manualMoved) this.sim.lastInput = { throttle: 0, steer: 0, action: false, boost: false };
    else
      this.sim.tick(
        this.lifecycleState === 'drivable'
          ? this.controls
          : { throttle: 0, steer: 0, action: false },
        seconds,
        rpm,
      );
    this.weapons.lightning.step(
      seconds,
      !manualMoved && !!this.sim.lastInput.lightning && this.lifecycleState === 'drivable',
      lightningProfile(this.sim.car.preset).chargeSeconds,
    );
    this.slotPulses.clear();
    this.slotPresses.clear();
  }

  /** Only crossing a lifecycle boundary sends an XState event. */
  synchronizeLifecycle() {
    const destroyed = this.sim.car.explodedAt !== null;
    if (destroyed && this.lifecycleState === 'drivable') {
      this.lifecycle.send({ type: 'DESTROYED' });
      this.weapons.stopFiring();
      this.clearSlotInput();
      this.sim.lastInput = { throttle: 0, steer: 0, action: false, boost: false };
    } else if (!destroyed && this.lifecycleState === 'destroyed')
      this.lifecycle.send({ type: 'RESPAWNED' });
  }

  reset() {
    this.clearSlotInput();
    this.sim.reset();
    this.damage.reset();
    this.weapons.reset();
    this.tirePaint.reset();
    this.pickupEffect.reset();
    this.synchronizeLifecycle();
  }

  /** Restore health without changing the vehicle's pose or other driving state. */
  restoreHealth() {
    this.sim.car.resetBurnable();
    this.synchronizeLifecycle();
  }

  setMode(mode: Parameters<Simulation['setMode']>[0]) {
    this.clearSlotInput();
    this.sim.setMode(mode);
    this.damage.reset();
    this.weapons.reset();
    this.tirePaint.reset();
    this.pickupEffect.reset();
    this.synchronizeLifecycle();
  }

  setPreset(preset: Parameters<Simulation['setPreset']>[0]) {
    this.clearSlotInput();
    this.sim.setPreset(preset);
    this.damage.reset();
    this.weapons.reset();
    this.tirePaint.reset();
    this.pickupEffect.reset();
    this.synchronizeLifecycle();
  }

  /** Advances vehicle health and fixed-step respawn timing without rendering. */
  advanceBurn(seconds: number): VehicleBurnFrame | null {
    if (this.sim.mode !== 'car') return null;
    const { car } = this.sim;
    car.advanceBurn(seconds);
    this.synchronizeLifecycle();
    const stage = car.stage;
    if (stage === 'intact') return null;
    let explosionStarted = false;
    let blastPulse = false;
    if (this.lifecycleState === 'destroyed') {
      if (!car.blastQueued) {
        car.blastQueued = true;
        explosionStarted = true;
      }
      car.blastAge += seconds;
      if (car.blastAge < 0.36 && car.blastAge - car.lastBlastEmission >= 1 / 30) {
        blastPulse = true;
        car.lastBlastEmission = car.blastAge;
      }
    }
    const frame = {
      stage,
      health: car.health,
      maxHealth: car.maxHealth,
      key: car,
      burnOriginLocal: { ...car.burnOriginLocal },
      blastAge: car.blastAge,
      explosionStarted,
      blastPulse,
    };
    if (
      this.lifecycleState === 'destroyed' &&
      car.blastAge >= vehicleCombustionConfig.respawnSeconds
    ) {
      this.sim.resetAtCurrentPose();
      this.damage.reset();
      this.synchronizeLifecycle();
    }
    return frame;
  }

  captureState() {
    return {
      id: this.id,
      label: this.label,
      appearance: this.appearance,
      slots: structuredClone(this.slots),
      slotHeld: [...this.slotHeld],
      slotPulses: [...this.slotPulses],
      slotPresses: [...this.slotPresses],
      blockedSlots: [...this.blockedSlots],
      previousSlotInput: [...this.previousSlotInput],
      activeEmitters: this.activeEmitters.map((emitter) => ({ ...emitter })),
      simulation: this.sim.captureState(),
      damage: this.damage.captureState(),
      weapons: this.weapons.captureState(),
      tirePaint: this.tirePaint.captureState(),
      pickupEffect: this.pickupEffect.captureState(),
      controls: copyControls(this.controls),
      controlSource: this.controlSource,
      lifecycle: this.lifecycle.getPersistedSnapshot(),
    };
  }

  restoreState(state: ReturnType<VehicleEntity['captureState']>) {
    if (state.id !== this.id) throw new Error('Checkpoint vehicle does not match');
    this.label = state.label;
    this.appearance = state.appearance;
    this.slots = structuredClone(state.slots);
    this.slotHeld = new Set(state.slotHeld);
    this.slotPulses = new Set(state.slotPulses);
    this.slotPresses = new Set(state.slotPresses);
    this.blockedSlots = new Set(state.blockedSlots);
    this.previousSlotInput = new Set(state.previousSlotInput);
    this.activeEmitters = state.activeEmitters.map((emitter) => ({ ...emitter }));
    this.sim.restoreState(state.simulation);
    this.damage.restoreState(state.damage);
    this.weapons.restoreState(state.weapons);
    this.tirePaint.restoreState(state.tirePaint);
    this.pickupEffect.restoreState(state.pickupEffect);
    this.controls = copyControls(state.controls);
    this.controlSource = state.controlSource;
    this.lifecycle.stop();
    this.lifecycle = createActor(lifecycleMachine, { snapshot: state.lifecycle }).start();
  }

  dispose() {
    this.disposed = true;
    this.pickupEffect.reset();
    this.clearSlotInput();
    this.lifecycle.stop();
  }
}
