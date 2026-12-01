import { test, expect } from 'vitest';
import {
  availableVehicleTools,
  numberedVehicleSlots,
} from '../packages/engine/src/vehicle/tools.ts';
import { defaultVehicleSlots } from '../packages/engine/src/vehicle/slots.ts';
import { visibleKeyboardControls } from '../packages/ui/src/components/vehicle-dialog/ControlsPanel.tsx';

test('controls reflect active assignments and hide disabled tools', () => {
  const slots = {
    ...defaultVehicleSlots,
    1: false,
    2: { action: 'rocket', activation: 'tap' },
    3: { action: 'machineGun', activation: 'hold' },
    4: false,
    5: false,
    6: false,
    7: false,
  };
  const policy = { toolsEnabled: true };
  const tools = availableVehicleTools(slots, true);
  const controls = visibleKeyboardControls(tools, numberedVehicleSlots(slots, policy));
  expect(
    controls
      .filter(({ id }) => id.startsWith('slot'))
      .map(({ id, label, keys }) => ({ id, label, keys })),
  ).toEqual([
    { id: 'slot1', label: 'Roof rockets', keys: ['1'] },
    { id: 'slot2', label: 'Machine guns', keys: ['2'] },
  ]);
  const safeTools = availableVehicleTools(slots, false);
  const safeControls = visibleKeyboardControls(
    safeTools,
    numberedVehicleSlots(slots, { ...policy, toolsEnabled: false }),
  );
  expect(safeControls.some(({ id }) => id.startsWith('slot'))).toBe(false);
  expect(safeControls.find(({ id }) => id === 'boost')?.keys).toEqual(['Shift']);
});
