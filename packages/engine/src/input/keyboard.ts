import type { Controls } from '../vehicle/simulation';
import { slotNumbers } from '../vehicle/slots';

export const slotKeyCodes = slotNumbers.map((slot) => `Digit${slot}`);

/** Display labels and physical KeyboardEvent.code values for host-owned controls UI. */
export const keyboardControls = [
  { id: 'accelerate', label: 'Accelerate', keys: ['W', '↑'], codes: ['KeyW', 'ArrowUp'] },
  {
    id: 'reverse',
    label: 'Reverse / brake with gas',
    keys: ['S', '↓'],
    codes: ['KeyS', 'ArrowDown'],
  },
  { id: 'left', label: 'Steer left', keys: ['A', '←'], codes: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Steer right', keys: ['D', '→'], codes: ['KeyD', 'ArrowRight'] },
  { id: 'handbrake', label: 'Handbrake', keys: ['Space'], codes: ['Space'] },
  {
    id: 'boost',
    label: 'Hold boost / charge burnout launch',
    keys: ['Shift'],
    codes: ['ShiftLeft', 'ShiftRight'],
  },
  ...slotNumbers.map((slot) => ({
    id: `slot${slot}`,
    label: `Activate slot ${slot}`,
    keys: [String(slot)],
    codes: [`Digit${slot}`],
  })),
  { id: 'slowMo', label: 'Hold slow-mo', keys: ['V'], codes: ['KeyV'] },
  { id: 'underglow', label: 'Toggle underglow', keys: ['U'], codes: ['KeyU'] },
  { id: 'horn', label: 'Horn', keys: ['H'], codes: ['KeyH'] },
  { id: 'clean', label: 'Reset screen', keys: ['C'], codes: ['KeyC'] },
  { id: 'targets', label: 'Flash destroyable objects', keys: ['F'], codes: ['KeyF'] },
  { id: 'pause', label: 'Pause', keys: ['P'], codes: ['KeyP'] },
  { id: 'exit', label: 'Exit', keys: ['Esc'], codes: ['Escape'] },
] as const;

export const movementKeys = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  ...slotKeyCodes,
]);

export const shortcutKeys = new Set([
  'KeyU',
  'KeyC',
  'KeyF',
  'KeyV',
  'KeyP',
  'KeyB',
  'KeyG',
  'KeyZ',
  'KeyX',
  'Escape',
]);

export function isEditableTarget(target: EventTarget | Event | null): boolean {
  const nodes = target instanceof Event ? target.composedPath() : [target];
  return nodes.some(
    (node) =>
      node instanceof Element &&
      !!node.closest('input, textarea, select, [contenteditable="true"]'),
  );
}

/** A reverse pedal doubles as a service brake when gas is held. */
export function drivePedals(gas: boolean, reverse: boolean): Pick<Controls, 'throttle' | 'brake'> {
  return { throttle: gas ? 1 : -Number(reverse), brake: Number(gas && reverse) };
}

export function readControls(held: ReadonlySet<string>): Controls {
  const forward = held.has('KeyW') || held.has('ArrowUp');
  const reverse = held.has('KeyS') || held.has('ArrowDown');
  return {
    ...drivePedals(forward, reverse),
    steer:
      Number(held.has('KeyA') || held.has('ArrowLeft')) -
      Number(held.has('KeyD') || held.has('ArrowRight')),
    action: held.has('Space'),
    boost: held.has('ShiftLeft') || held.has('ShiftRight'),
    slots: slotNumbers.filter((slot) => held.has(`Digit${slot}`)),
  };
}
