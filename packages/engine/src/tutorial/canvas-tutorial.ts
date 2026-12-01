import {
  CanvasWorld,
  type CanvasWorldOptions,
  type CanvasWorldFrame,
} from '../game/canvas/canvas-world';
import type { CanvasLevel } from '../game/canvas/canvas-level';
import { Tutorial, type TutorialOptions, type TutorialStep } from './tutorial';
import {
  TutorialCallout,
  tutorialColors,
  type TutorialCalloutLayout,
  type TutorialTheme,
  type TutorialPlacement,
} from './tutorial-callout';
import type { SceneGeometry } from '../game/scene-geometry';
import { TutorialGround } from './tutorial-ground';

export type CanvasTutorialStep = TutorialStep<CanvasWorld> & {
  /** Complete starting scene, restored on every entry. Hooks may inject additional objects/liquids. */
  scene?: CanvasLevel;
  drawGround?: SceneGeometry['drawGround'];
};
export type CanvasTutorialOptions = Omit<TutorialOptions<CanvasWorld>, 'context' | 'steps'> & {
  level: CanvasLevel;
  steps: readonly CanvasTutorialStep[];
  world?: Omit<CanvasWorldOptions, 'onStep' | 'drawGround'>;
  reducedMotion?: boolean;
  theme?: TutorialTheme;
  placement?: TutorialPlacement;
  /** A fresh horn press advances completed goals. Never skips an unfinished action. */
  continueOnHorn?: boolean;
  /** CSS-pixel bounds for optional host-owned buttons in the instruction area. */
  onCallout?: (layout: TutorialCalloutLayout | null) => void;
  /** Screen-space HUD or host overlays, after scene grading and tutorial lettering. */
  onOverlay?: (context: CanvasRenderingContext2D, frame: CanvasWorldFrame) => void;
};

/** Canvas host for the generic sequencer. It owns the world and disposes all lesson resources. */
export class CanvasTutorial {
  readonly runtime: CanvasWorld;
  readonly tutorial: Tutorial<CanvasWorld>;
  private callout = new TutorialCallout();
  private theme: TutorialTheme;
  private ground = new TutorialGround();
  constructor(canvas: HTMLCanvasElement, options: CanvasTutorialOptions) {
    this.theme = options.theme ?? 'light';
    this.runtime = new CanvasWorld(canvas, options.level, {
      ...options.world,
      onHorn: () => {
        options.world?.onHorn?.();
        if (options.continueOnHorn && this.tutorial.snapshot.phase === 'completed')
          this.tutorial.continue();
      },
      drawGround: (ctx, scroll, viewport) => {
        this.ground.draw(ctx, scroll, viewport, this.theme);
        const state = this.tutorial?.snapshot;
        if (!state) return;
        options.steps[state.index].drawGround?.(ctx, scroll, viewport);
      },
      onStep: (seconds) => {
        this.tutorial.update(seconds);
      },
      onPresent: (ctx, frame) => {
        options.world?.onPresent?.(ctx, frame);
        const state = this.tutorial.snapshot;
        if (this.theme === 'dark') {
          // Cool night exposure covers the car, smoke and effects before readable UI.
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          ctx.fillStyle = '#bec8d4';
          const { width, height } = this.runtime.renderer.viewportSize();
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
        // Reset at the dark midpoint; interpolate the scene back in with the lettering.
        if (['leaving', 'preparing', 'entering', 'error'].includes(state.phase)) {
          const alpha = 1 - state.opacity;
          ctx.save();
          ctx.globalAlpha = alpha * alpha * (3 - 2 * alpha);
          ctx.fillStyle = tutorialColors[this.theme].ground;
          const { width, height } = this.runtime.renderer.viewportSize();
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
        const layout = this.callout.draw(
          ctx,
          this.runtime.renderer,
          this.runtime.world.sim,
          state,
          this.tutorial.step,
          options.steps.length,
          this.theme,
          options.placement,
          this.runtime.getSafeViewport(),
        );
        options.onCallout?.(layout);
        options.onOverlay?.(ctx, frame);
      },
    });
    try {
      this.tutorial = new Tutorial({
        ...options,
        fadeSeconds: options.reducedMotion ? 0 : options.fadeSeconds,
        context: this.runtime,
        onBeforeStep: (runtime, visit) => {
          const level = options.steps[visit.index].scene ?? options.level;
          runtime.setLevel(level);
          return options.onBeforeStep?.(runtime, visit);
        },
        onChange: (state) => {
          this.runtime.setInputEnabled(['active', 'completed', 'complete'].includes(state.phase));
          options.onChange?.(state);
        },
      });
      this.tutorial.start();
      this.setTheme(this.theme);
    } catch (error) {
      this.runtime.dispose();
      throw error;
    }
  }
  setTheme(theme: TutorialTheme) {
    this.theme = theme;
    this.runtime.renderer.setSurfaceTone(theme);
  }
  dispose() {
    try {
      this.tutorial.dispose();
    } finally {
      this.runtime.dispose();
    }
  }
}
