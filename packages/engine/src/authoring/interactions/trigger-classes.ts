import { cloneState } from '../../state/clone-state';
import type { TriggerOptions, TriggerPhase } from '../config/contracts';

type ClassOwnership = { original: boolean; applied: boolean };
type Entry = {
  phase: TriggerPhase;
  entered?: string;
  dwelling?: string;
  success?: string;
  tokens: Map<string, ClassOwnership>;
};
export type TriggerClassesState = Map<HTMLElement, Entry>;
const tokens = (value = '') => value.split(/\s+/u).filter(Boolean);

/** Only configured tokens are owned. Unrelated host classes are never replaced. */
export class TriggerClasses {
  private readonly entries: TriggerClassesState = new Map();

  apply(target: HTMLElement, config: TriggerOptions, phase: TriggerPhase) {
    const previous = this.entries.get(target);
    const { enteredClass: entered, dwellingClass: dwelling, successClass: success } = config;
    if (!previous && !entered && !dwelling && !success) return;
    if (
      previous?.phase === phase &&
      previous.entered === entered &&
      previous.dwelling === dwelling &&
      previous.success === success
    )
      return;
    const owned = previous?.tokens ?? new Map<string, ClassOwnership>();
    const available = new Set([...tokens(entered), ...tokens(dwelling), ...tokens(success)]);
    const desired = new Set(
      tokens(
        phase === 'entered'
          ? entered
          : phase === 'dwelling'
            ? dwelling
            : phase === 'success'
              ? success
              : '',
      ),
    );
    for (const [token, ownership] of owned) {
      if (available.has(token)) continue;
      this.restoreToken(target, token, ownership);
      owned.delete(token);
    }
    for (const token of available) {
      const current = target.classList.contains(token);
      const ownership = owned.get(token) ?? { original: current, applied: current };
      const applied = desired.has(token);
      if (current !== applied) target.classList.toggle(token, applied);
      ownership.applied = applied;
      owned.set(token, ownership);
    }
    if (available.size)
      this.entries.set(target, { phase, entered, dwelling, success, tokens: owned });
    else this.entries.delete(target);
  }

  private restoreToken(target: HTMLElement, token: string, owned: ClassOwnership) {
    const current = target.classList.contains(token);
    if (current === owned.applied && current !== owned.original)
      target.classList.toggle(token, owned.original);
  }

  restore(target: HTMLElement) {
    for (const [token, owned] of this.entries.get(target)?.tokens ?? [])
      this.restoreToken(target, token, owned);
    this.entries.delete(target);
  }

  reset() {
    for (const target of this.entries.keys()) this.restore(target);
  }

  captureState(): TriggerClassesState {
    return cloneState(this.entries);
  }

  restoreState(state: TriggerClassesState) {
    this.reset();
    for (const [target, entry] of cloneState(state)) {
      this.entries.set(target, entry);
      for (const [token, owned] of entry.tokens)
        if (target.classList.contains(token) !== owned.applied)
          target.classList.toggle(token, owned.applied);
    }
  }
}
