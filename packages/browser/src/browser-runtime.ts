import { GameLoop, type GameWorld } from '@joy-ride/game/engine';

import type { PlaygroundRegistry } from '@joy-ride/game/playground';
import { PagePlayground } from './page/page-playground';

/** Resource lifetime and the browser clock belong to the runtime, independently of React. */
export class BrowserResources {
  private releases: (() => void)[] = [];
  private disposed = false;
  own(release: () => void) {
    if (this.disposed) {
      try {
        release();
      } catch (error) {
        console.error('JoyRide cleanup failed', error);
      }
    } else this.releases.push(release);
  }
  disown(release: () => void) {
    const index = this.releases.lastIndexOf(release);
    if (index >= 0) this.releases.splice(index, 1);
  }
  listen<E extends Event>(
    target: EventTarget,
    type: string,
    listener: (event: E) => void,
    options?: boolean | AddEventListenerOptions,
  ) {
    target.addEventListener(type, listener as EventListener, options);
    this.own(() => target.removeEventListener(type, listener as EventListener, options));
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const release of this.releases.splice(0).reverse()) {
      try {
        release();
      } catch (error) {
        console.error('JoyRide cleanup failed', error);
      }
    }
  }
}

export class BrowserRuntime {
  readonly page: PagePlayground | null;
  private loop?: GameLoop;
  private disposed = false;
  private readonly resources = new BrowserResources();
  constructor(
    readonly world: GameWorld,
    registry?: PlaygroundRegistry | null,
  ) {
    this.resources.own(() => world.dispose());
    try {
      this.page = registry ? new PagePlayground(registry, world) : null;
      if (this.page) this.resources.own(() => this.page!.dispose());
    } catch (error) {
      this.resources.dispose();
      throw error;
    }
  }
  clock(
    active: () => boolean,
    step: (seconds: number) => void,
    present: (time: number, elapsed: number) => void,
  ) {
    if (this.disposed) throw new Error('Browser runtime is disposed');
    if (this.loop) throw new Error('Browser runtime already has a clock');
    this.loop = new GameLoop(
      () => {
        this.page?.beginFrame();
        return active();
      },
      step,
      present,
      1 / 120,
      12,
      (error) => {
        this.page?.registry.report(error);
        const focus = this.world.focusVehicle;
        if (focus) this.world.renderer.restorePage(focus.sim);
      },
      (seconds) => this.world.advanceTime(seconds),
    );
    this.resources.own(() => this.loop?.stop());
    return this.loop;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.resources.dispose();
  }
}

export { invokeHost } from '@joy-ride/game/engine';
