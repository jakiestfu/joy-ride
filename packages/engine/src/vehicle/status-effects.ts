import { liquidConfig } from '../physics/liquid/liquid-config';
import { cloneState } from '../state/clone-state';

/** Systems can introduce their own numeric multiplier names without changing this store. */
export type VehicleModifier = string;
export type StatusEffectDefinition = {
  lifetime: { unit: 'distanceM' | 'seconds'; amount: number };
  /** Multipliers at full strength; each returns to 1 as the effect expires. */
  modifiers: Partial<Record<VehicleModifier, number>>;
  /** Additive stat changes, with the same lifetime and optional intensity curve. */
  additiveModifiers?: Partial<Record<VehicleModifier, number>>;
  intensity?: 'linear' | 'pulse' | 'constant';
};

/** Held boost grants extra drive force and adds speed over the configured duration. */
export function boostStatusEffect(
  gainMps: number,
  capacitySeconds: number,
): StatusEffectDefinition {
  return {
    // The held input refreshes this every physics step; release removes it.
    lifetime: { unit: 'seconds', amount: 1 },
    modifiers: { driveForce: 1.08, grip: 1.04 },
    additiveModifiers: { forwardAccelerationMps2: gainMps / Math.max(0.1, capacitySeconds) },
  };
}

export const vehicleStatusEffects = {
  oil: {
    lifetime: { unit: 'distanceM', amount: liquidConfig.oil.effectDistanceM },
    modifiers: { grip: liquidConfig.oil.minimumGrip },
  },
  mud: {
    lifetime: { unit: 'distanceM', amount: liquidConfig.mud.effectDistanceM },
    modifiers: {
      grip: liquidConfig.mud.minimumGrip,
      speed: liquidConfig.mud.speedFactor,
      driveForce: liquidConfig.mud.driveForceFactor,
    },
  },
} as const satisfies Record<string, StatusEffectDefinition>;

/** Contact modifiers end as soon as a wheel leaves the material. */
export const vehicleContactModifiers = {
  mud: {
    grip: liquidConfig.mud.contactGrip,
    speed: liquidConfig.mud.contactSpeedFactor,
    driveForce: liquidConfig.mud.contactDriveForceFactor,
  },
} as const satisfies Record<string, Partial<Record<VehicleModifier, number>>>;

type ActiveEffect = { remaining: number; definition: StatusEffectDefinition };

function effectStrength(effect: ActiveEffect, leadSeconds = 0) {
  const remaining =
    effect.definition.lifetime.unit === 'seconds'
      ? Math.max(0, effect.remaining - leadSeconds)
      : effect.remaining;
  const fraction = Math.min(1, remaining / effect.definition.lifetime.amount);
  if (effect.definition.intensity === 'constant') return remaining > 0 ? 1 : 0;
  return effect.definition.intensity === 'pulse' ? Math.sin(Math.PI * (1 - fraction)) : fraction;
}

/** Vehicle-owned modifiers. Sources may target a tire or the whole vehicle. */
export class VehicleStatusEffects {
  private active = new Map<string, Map<number | 'vehicle', ActiveEffect>>();
  private contacts = new Map<
    string,
    Map<number | 'vehicle', Partial<Record<VehicleModifier, number>>>
  >();

  captureState() {
    return cloneState({ active: this.active, contacts: this.contacts });
  }

  restoreState(state: ReturnType<VehicleStatusEffects['captureState']>) {
    const restored = cloneState(state);
    this.active = restored.active;
    this.contacts = restored.contacts;
  }

  setContacts(
    id: string,
    modifiers: Partial<Record<VehicleModifier, number>>,
    tires: readonly number[],
  ) {
    if (tires.length) this.contacts.set(id, new Map(tires.map((tire) => [tire, modifiers])));
    else this.contacts.delete(id);
  }

  apply(id: string, definition: StatusEffectDefinition, tire?: number) {
    if (definition.lifetime.amount <= 0) return;
    let targets = this.active.get(id);
    if (!targets) {
      targets = new Map();
      this.active.set(id, targets);
    }
    targets.set(tire ?? 'vehicle', {
      remaining: definition.lifetime.amount,
      definition,
    });
  }

  remaining(id: string, tire?: number) {
    const targets = this.active.get(id);
    if (tire !== undefined) return targets?.get(tire)?.remaining ?? 0;
    return Math.max(0, ...[...(targets?.values() ?? [])].map((effect) => effect.remaining));
  }

  remove(id: string) {
    this.active.delete(id);
  }

  /** Additive modifiers are useful for impulses that still need a finite lifetime. */
  bonus(modifier: VehicleModifier, tire?: number, count = 4, leadSeconds = 0) {
    if (tire === undefined) {
      let total = 0;
      for (let index = 0; index < count; index++)
        total += this.bonus(modifier, index, count, leadSeconds);
      return total / count;
    }
    let total = 0;
    for (const targets of this.active.values())
      for (const target of ['vehicle', tire] as const) {
        const effect = targets.get(target);
        total +=
          (effect?.definition.additiveModifiers?.[modifier] ?? 0) *
          (effect ? effectStrength(effect, leadSeconds) : 0);
      }
    return total;
  }

  indicators() {
    const ids = new Set([...this.active.keys(), ...this.contacts.keys()]);
    return [...ids].map((id) => {
      const effects = this.active.get(id);
      const fraction = Math.max(
        0,
        ...[...(effects?.values() ?? [])].map((effect) =>
          Math.min(1, effect.remaining / effect.definition.lifetime.amount),
        ),
      );
      return {
        label: id.charAt(0).toUpperCase() + id.slice(1),
        fraction: this.contacts.has(id) ? 1 : fraction,
      };
    });
  }

  factor(modifier: VehicleModifier, tire?: number, count = 4) {
    return this.factorFrom(null, modifier, tire, count);
  }

  factorFrom(id: string | null, modifier: VehicleModifier, tire?: number, count = 4) {
    if (tire === undefined) {
      let total = 0;
      for (let index = 0; index < count; index++) total += this.factorFrom(id, modifier, index);
      return total / count;
    }
    let product = 1;
    for (const [effectId, targets] of this.active)
      for (const target of ['vehicle', tire] as const) {
        if (id !== null && effectId !== id) continue;
        const effect = targets.get(target);
        const full = effect?.definition.modifiers[modifier];
        if (effect && full !== undefined) {
          const strength = effectStrength(effect);
          product *= 1 + (full - 1) * strength;
        }
      }
    for (const [effectId, targets] of this.contacts)
      for (const target of ['vehicle', tire] as const) {
        if (id !== null && effectId !== id) continue;
        product *= targets.get(target)?.[modifier] ?? 1;
      }
    return product;
  }

  advance(distanceM: number, seconds: number) {
    for (const [id, targets] of this.active) {
      for (const [target, effect] of targets) {
        const elapsed = effect.definition.lifetime.unit === 'distanceM' ? distanceM : seconds;
        effect.remaining = Math.max(0, effect.remaining - Math.max(0, elapsed));
        if (effect.remaining === 0) targets.delete(target);
      }
      if (targets.size === 0) this.active.delete(id);
    }
  }

  clearTire(tire: number) {
    for (const [id, targets] of this.active) {
      targets.delete(tire);
      if (targets.size === 0) this.active.delete(id);
    }
    for (const [id, targets] of this.contacts) {
      targets.delete(tire);
      if (targets.size === 0) this.contacts.delete(id);
    }
  }

  clear() {
    this.active.clear();
    this.contacts.clear();
  }
}
