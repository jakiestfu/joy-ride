import type { Controls } from './simulation';
import {
  defaultVehicleSlots,
  slotNumbers,
  type SlotNumber,
  type VehicleSlots,
  type VehicleSlot,
} from './slots';

export type VehicleTool = VehicleSlot['action'];
export type VehicleToolPolicy = {
  toolsEnabled?: boolean;
};
export type VehicleToolDefinition = {
  id: VehicleTool;
  label: string;
  keys: readonly string[];
  description: string;
};

/** Shared catalog for availability, host UI, and shortcuts. */
export const vehicleTools: readonly VehicleToolDefinition[] = [
  {
    id: 'boost',
    label: 'Boost',
    keys: ['Shift'],
    description: 'Burn rear tracks while held',
  },
  {
    id: 'eject',
    label: 'Liquid',
    keys: ['1'],
    description: 'Pour while held',
  },
  {
    id: 'machineGun',
    label: 'Machine guns',
    keys: ['2'],
    description: 'Fire while held',
  },
  {
    id: 'flamethrower',
    label: 'Flamethrower',
    keys: ['3'],
    description: 'Burn objects while held',
  },
  {
    id: 'rocket',
    label: 'Roof rockets',
    keys: ['4'],
    description: 'Launch, then repeat while held',
  },
  {
    id: 'ghost',
    label: 'Ghost mode',
    keys: ['5'],
    description: 'Phase while held',
  },
  {
    id: 'attractor',
    label: 'Attractor',
    keys: ['6'],
    description: 'Pull nearby letters and debris',
  },
  {
    id: 'lightning',
    label: 'Lightning',
    keys: ['7'],
    description: 'Hold to charge and repeatedly discharge',
  },
];

/** Physical keys follow the enabled assignments in authored slot order. */
export function numberedVehicleSlots(
  slots: Readonly<VehicleSlots> = defaultVehicleSlots,
  policy: VehicleToolPolicy = {},
): { number: SlotNumber; source: SlotNumber; slot: VehicleSlot }[] {
  const numbered: { number: SlotNumber; source: SlotNumber; slot: VehicleSlot }[] = [];
  for (const source of slotNumbers) {
    const slot = slots[source];
    if (!slot || (policy.toolsEnabled === false && slot.action !== 'boost')) continue;
    numbered.push({ number: slotNumbers[numbered.length], source, slot });
  }
  return numbered;
}

export function availableVehicleTools(
  slots: Readonly<VehicleSlots> = defaultVehicleSlots,
  toolsEnabled = true,
) {
  const assignments = numberedVehicleSlots(slots, { toolsEnabled });
  return vehicleTools
    .filter((tool) => toolsEnabled || tool.id === 'boost')
    .map((tool) => ({
      ...tool,
      keys: [
        ...(tool.id === 'boost' ? ['Shift'] : []),
        ...assignments
          .filter(({ slot }) => slot.action === tool.id)
          .map(({ number }) => String(number)),
      ],
    }));
}

/** Run before physics so player and scripted input share one policy. */
export function filterVehicleToolControls(input: Controls, toolsEnabled = true): Controls {
  let effective = input;
  if (!toolsEnabled) {
    effective = { ...input };
    for (const tool of vehicleTools) if (tool.id !== 'boost') effective[tool.id] = false;
  }
  if (effective.ghost) {
    if (effective === input) effective = { ...input };
    effective.boost =
      effective.eject =
      effective.machineGun =
      effective.flamethrower =
      effective.rocket =
      effective.attractor =
      effective.lightning =
        false;
  }
  return effective;
}
