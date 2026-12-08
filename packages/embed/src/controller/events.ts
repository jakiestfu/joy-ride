import { invokeHost } from '@joy-ride/browser/lifecycle';
import type { PlaygroundEventMap, PlaygroundState } from '../contracts';

export class EmbedEvents {
  private readonly subscriptions = new Set<() => void>();

  constructor(
    private readonly root: EventTarget,
    private readonly report: (error: unknown) => void,
    private readonly isStopped: () => boolean,
  ) {}

  on<Name extends keyof PlaygroundEventMap>(
    event: Name,
    listener: (detail: PlaygroundEventMap[Name]) => void,
  ) {
    if (this.isStopped()) throw new Error('Playground is disposed');
    let subscribed = true;
    const callback: EventListener = (raw) => {
      const detail = (raw as CustomEvent).detail;
      if (event === 'dispose' || event === 'engagement:start' || event === 'engagement:stop') {
        if (subscribed) {
          try {
            listener(detail);
          } catch (error) {
            this.report(error);
          }
        }
        return;
      }
      queueMicrotask(() => {
        if (this.isStopped() || !subscribed) return;
        try {
          listener(detail);
        } catch (error) {
          if (event !== 'diagnostic') this.report(error);
        }
      });
    };
    this.root.addEventListener(`joyride:${event}`, callback);
    const unsubscribe = () => {
      subscribed = false;
      this.root.removeEventListener(`joyride:${event}`, callback);
      this.subscriptions.delete(unsubscribe);
    };
    this.subscriptions.add(unsubscribe);
    return unsubscribe;
  }

  emitDispose() {
    this.root.dispatchEvent(new CustomEvent('joyride:dispose'));
  }

  emitStateChange(detail: PlaygroundState | null) {
    this.root.dispatchEvent(new CustomEvent('joyride:state:change', { bubbles: true, detail }));
  }

  clear() {
    for (const unsubscribe of this.subscriptions) invokeHost(this.report, unsubscribe);
    this.subscriptions.clear();
  }
}
