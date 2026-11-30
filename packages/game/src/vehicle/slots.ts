import { liquidKind, type LiquidSource } from '../physics/liquid/liquid-config';

/** Numbered vehicle actions. Input bindings never encode a material or weapon name. */
export const slotNumbers = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type SlotNumber = (typeof slotNumbers)[number];
export type SlotActivation = 'tap' | 'hold';
export const vehicleSlotActions = [
  'eject',
  'machineGun',
  'flamethrower',
  'rocket',
  'ghost',
  'attractor',
  'lightning',
  'boost',
] as const;
export type VehicleSlotAction = (typeof vehicleSlotActions)[number];
export type LiquidSlot = {
  action: 'eject';
  liquid: string;
  activation?: SlotActivation;
  rate?: number;
  amount?: number;
};
export type ToolSlot = {
  action: Exclude<VehicleSlotAction, 'eject'>;
  liquid?: never;
  activation?: SlotActivation;
  rate?: never;
  amount?: never;
};
export type VehicleSlot = LiquidSlot | ToolSlot;
export type VehicleSlots = Partial<Record<SlotNumber, VehicleSlot | false>>;
export type LiquidEmission = { slot: SlotNumber; liquid: string; amount: number };
const preparedSlotConfiguration = Symbol('prepared vehicle slots');
export type PreparedVehicleSlots = Readonly<VehicleSlots> & {
  readonly [preparedSlotConfiguration]: true;
};

export const defaultVehicleSlots: Readonly<VehicleSlots> = Object.freeze({
  1: Object.freeze({ action: 'eject', liquid: 'oil', activation: 'hold', rate: 6, amount: 0.65 }),
  2: Object.freeze({ action: 'machineGun', activation: 'hold' }),
  3: Object.freeze({ action: 'flamethrower', activation: 'hold' }),
  4: Object.freeze({ action: 'rocket', activation: 'hold' }),
  5: Object.freeze({ action: 'ghost', activation: 'hold' }),
  6: Object.freeze({ action: 'attractor', activation: 'hold' }),
  7: Object.freeze({ action: 'lightning', activation: 'hold' }),
});

export function slotNumber(value: number): SlotNumber {
  if (!Number.isInteger(value) || value < 1 || value > 9)
    throw new RangeError('Vehicle slots use whole numbers from 1 to 9.');
  return value as SlotNumber;
}

const actions = new Set<string>(vehicleSlotActions);
const commonKeys = new Set(['action', 'activation']);
const liquidKeys = new Set([...commonKeys, 'liquid', 'rate', 'amount']);

/** Also used by schema validation for partial composition layers. */
export function validateVehicleSlotPatch(
  value: unknown,
  path = 'slots',
  complete = true,
  fail: (path: string, message: string) => never = (path, message) => {
    throw new TypeError(`${path}: ${message}`);
  },
): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail(path, 'expected a slot configuration object.');
  for (const [key, entry] of Object.entries(value)) {
    if (!/^[1-9]$/.test(key)) fail(`${path}.${key}`, 'slot must be from 1 to 9.');
    if (entry === false) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      fail(`${path}.${key}`, 'expected an action or false.');
    const slot = entry as Record<string, unknown>;
    if (
      (complete || slot.action !== undefined) &&
      (typeof slot.action !== 'string' || !actions.has(slot.action))
    )
      fail(`${path}.${key}.action`, 'choose a supported vehicle action.');
    if (slot.activation !== undefined && slot.activation !== 'tap' && slot.activation !== 'hold')
      fail(`${path}.${key}.activation`, 'choose tap or hold.');
    const allowed =
      slot.action === 'eject' || (!complete && slot.action === undefined) ? liquidKeys : commonKeys;
    for (const field of Object.keys(slot))
      if (!allowed.has(field))
        fail(`${path}.${key}.${field}`, 'unsupported option for this action.');
    if (
      slot.action === 'eject' &&
      complete &&
      (typeof slot.liquid !== 'string' || !slot.liquid.trim())
    )
      fail(`${path}.${key}.liquid`, 'choose a liquid definition.');
    if (slot.liquid !== undefined && (typeof slot.liquid !== 'string' || !slot.liquid.trim()))
      fail(`${path}.${key}.liquid`, 'choose a liquid definition.');
    for (const field of ['rate', 'amount'])
      if (
        slot[field] !== undefined &&
        (typeof slot[field] !== 'number' || !Number.isFinite(slot[field]) || slot[field] <= 0)
      )
        fail(`${path}.${key}.${field}`, 'expected a positive finite amount.');
  }
}

/** Assignment replaces explicit overrides and retains the ordinary default slots. */
export function normalizeVehicleSlots(input: VehicleSlots): PreparedVehicleSlots {
  if (
    input &&
    typeof input === 'object' &&
    (input as PreparedVehicleSlots)[preparedSlotConfiguration]
  )
    return input as PreparedVehicleSlots;
  validateVehicleSlotPatch(input);
  const result: VehicleSlots = { ...defaultVehicleSlots };
  for (const number of slotNumbers) {
    const configured = input[number];
    if (configured === undefined) continue;
    if (configured === false) result[number] = false;
    else if (configured.action === 'eject')
      result[number] = Object.freeze({ activation: 'hold', rate: 6, amount: 0.65, ...configured });
    else result[number] = Object.freeze({ activation: 'hold', ...configured });
  }
  for (const slot of Object.values(result))
    if (slot && slot.action === 'eject') liquidKind(slot.liquid as LiquidSource);
  Object.defineProperty(result, preparedSlotConfiguration, { value: true });
  return Object.freeze(result) as PreparedVehicleSlots;
}
