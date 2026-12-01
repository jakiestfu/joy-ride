import { cloneState } from '../../state/clone-state';

export const triggerControlSelector = 'input[type="checkbox"],[role="checkbox"],[role="switch"]';
type ControlValue = { checked: boolean; indeterminate: boolean } | { aria: string | null };
export type TriggerControlsState = Map<
  HTMLElement,
  { initial: ControlValue; current: ControlValue }
>;

function read(control: HTMLElement): ControlValue {
  return control instanceof HTMLInputElement
    ? { checked: control.checked, indeterminate: control.indeterminate }
    : { aria: control.getAttribute('aria-checked') };
}
function write(control: HTMLElement, value: ControlValue) {
  if ('checked' in value && control instanceof HTMLInputElement) {
    control.checked = value.checked;
    control.indeterminate = value.indeterminate;
  } else if ('aria' in value) {
    if (value.aria === null) control.removeAttribute('aria-checked');
    else control.setAttribute('aria-checked', value.aria);
  }
}

/** Remember authored control values without replaying click handlers on reset. */
export class TriggerControls {
  private readonly initial = new Map<HTMLElement, ControlValue>();

  sync(controls: Set<HTMLElement>) {
    for (const [control, value] of this.initial)
      if (!controls.has(control)) {
        write(control, value);
        this.initial.delete(control);
      }
    for (const control of controls)
      if (!this.initial.has(control)) this.initial.set(control, read(control));
  }

  reset() {
    for (const [control, value] of this.initial) write(control, value);
  }

  resetTarget(target: HTMLElement) {
    const value = this.initial.get(target);
    if (value) write(target, value);
  }

  captureState(): TriggerControlsState {
    return cloneState(
      new Map(
        [...this.initial].map(([control, initial]) => [
          control,
          { initial, current: read(control) },
        ]),
      ),
    );
  }

  restoreState(state: TriggerControlsState) {
    this.reset();
    this.initial.clear();
    for (const [control, { initial, current }] of cloneState(state)) {
      this.initial.set(control, initial);
      write(control, current);
    }
  }

  dispose() {
    this.reset();
    this.initial.clear();
  }
}
