import { installPageLayers, loadRenderer } from '@joy-ride/engine/rendering';
import type { BrowserSession } from './browser-session';

/** Preserve runtime boundaries when another bundler consumes the npm distribution. */
export const loadBrowserSession = async () => {
  const [{ BrowserSessionCore }, { Renderer }] = await Promise.all([
    import('./browser-session-core'),
    loadRenderer(),
  ]);
  return (...args: ConstructorParameters<typeof BrowserSession>) =>
    new BrowserSessionCore(args[0], args[1] ?? {}, args[2] ?? {}, { Renderer, installPageLayers });
};
