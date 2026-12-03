import { GameLoop, type GameWorld } from '@joy-ride/engine/engine';

import type { PlaygroundRegistry } from '@joy-ride/engine/playground';
import { PagePlayground } from './page/page-playground';

import { BrowserResources } from './browser-resources';
export { BrowserResources } from './browser-resources';

export class BrowserRuntime {
  readonly page: PagePlayground | null;
  private loop?: GameLoop;
  private disposed = false;
  private readonly resources = new BrowserResources();
  constructor(
    readonly world: GameWorld,
    registry?: PlaygroundRegistry | null,
    pageActive = true,
  ) {
    this.resources.own(() => world.dispose());
    try {
      this.page = registry ? new PagePlayground(registry, world, pageActive) : null;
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

export { invokeHost } from '@joy-ride/engine/engine';
