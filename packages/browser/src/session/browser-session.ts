import { Renderer, installPageLayers } from '@joy-ride/engine/rendering';
import type { BrowserSessionOptions, BrowserPresentation } from '../contracts';
import { BrowserSessionCore } from './browser-session-core';

/** Synchronous integration for hosts that already load the engine. */
export class BrowserSession extends BrowserSessionCore {
  constructor(
    canvas: HTMLCanvasElement,
    options: BrowserSessionOptions = {},
    presentation: BrowserPresentation = {},
  ) {
    super(canvas, options, presentation, { Renderer, installPageLayers });
  }
}
