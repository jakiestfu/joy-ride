import type { Renderer } from '../rendering/renderer';
import type { Simulation, Vec2 } from '../vehicle/simulation';
import type { TutorialSnapshot, TutorialStep } from './tutorial';

export type TutorialTheme = 'light' | 'dark';
export type TutorialPlacement = 'vehicle' | 'split';
export type TutorialCalloutLayout = {
  left: number;
  top: number;
  width: number;
  height: number;
  controlsTop: number;
  opacity: number;
};
export const tutorialColors = {
  light: {
    ground: '#f5f4f0',
    panel: '#fff',
    ink: '#1d1c1b',
    muted: '#73706c',
    line: '#d8d5ce',
    accent: '#dc3027',
  },
  dark: {
    ground: '#191817',
    panel: '#24211e',
    ink: '#efede8',
    muted: '#a29d95',
    line: '#3e3934',
    accent: '#f04437',
  },
} as const;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export const tutorialCalloutWidth = (viewport: { width: number }, placement: TutorialPlacement) =>
  placement === 'split' && viewport.width >= 760
    ? Math.min(400, viewport.width / 2 - 48)
    : Math.min(360, viewport.width - 32);

/** CSS-pixel layout: vehicle-attached or centered in a stable reading area. */
export function placeTutorialCallout(
  car: Vec2,
  viewport: { width: number; height: number },
  height: number,
  placement: TutorialPlacement = 'vehicle',
): TutorialCalloutLayout {
  const width = tutorialCalloutWidth(viewport, placement);
  if (placement === 'split') {
    const wide = viewport.width >= 760;
    const left = wide ? viewport.width * 0.75 - width / 2 : (viewport.width - width) / 2;
    const top = clamp(
      wide ? (viewport.height - height) / 2 : 64,
      16,
      Math.max(16, viewport.height - height - 16),
    );
    return { left, top, width, height, controlsTop: top + height - 48, opacity: 1 };
  }
  const right = viewport.width >= 760 && car.x + 80 + width <= viewport.width - 16;
  const left = right ? car.x + 80 : clamp(car.x - width / 2, 16, viewport.width - width - 16);
  const top = clamp(
    right ? car.y - height / 2 : car.y - height - 80,
    16,
    Math.max(16, viewport.height - height - 16),
  );
  return { left, top, width, height, controlsTop: top + height - 48, opacity: 1 };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const result: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      result.push(line);
      line = word;
    } else line = next;
  }
  if (line) result.push(line);
  return result;
}

/** Plain lettering; no outline or blur over the world. */
function paintText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width?: number,
) {
  if (width === undefined) {
    ctx.fillText(text, x, y);
  } else {
    ctx.fillText(text, x, y, width);
  }
}

/** Screen-space lettering drawn over effects and connected to the car. Type never rotates or zooms. */
export class TutorialCallout {
  private wrapped = new Map<string, string[]>();
  private wrapText(ctx: CanvasRenderingContext2D, text: string, width: number) {
    const key = `${ctx.font}:${Math.round(width * 10)}:${text}`;
    let lines = this.wrapped.get(key);
    if (!lines) {
      lines = wrap(ctx, text, width);
      this.wrapped.set(key, lines);
      if (this.wrapped.size > 16) this.wrapped.delete(this.wrapped.keys().next().value!);
    }
    return lines;
  }
  draw<Context>(
    ctx: CanvasRenderingContext2D,
    renderer: Renderer,
    sim: Simulation,
    state: TutorialSnapshot,
    step: TutorialStep<Context>,
    total: number,
    theme: TutorialTheme,
    placement: TutorialPlacement = 'vehicle',
    safeViewport?: { x: number; y: number; width: number; height: number },
  ): TutorialCalloutLayout | null {
    if (['idle', 'preparing', 'error', 'disposed'].includes(state.phase)) return null;
    const scale = renderer.presentationScale();
    const viewport = renderer.viewportSize();
    const screen = safeViewport ?? {
      x: 0,
      y: 0,
      width: viewport.width * scale,
      height: viewport.height * scale,
    };
    const point = renderer.vehicleViewportPosition(sim.body.position);
    const car = { x: point.x * scale - screen.x, y: point.y * scale - screen.y };
    const colors = tutorialColors[theme];
    const width = tutorialCalloutWidth(screen, placement);
    const complete = state.phase === 'complete';
    ctx.save();
    ctx.scale(1 / scale, 1 / scale);
    ctx.font = '700 20px system-ui, sans-serif';
    const title = this.wrapText(ctx, complete ? 'You’re ready.' : step.title, width - 40);
    ctx.font = '400 14px system-ui, sans-serif';
    const body = this.wrapText(
      ctx,
      complete ? 'Keep driving, or replay a lesson below.' : step.body,
      width - 40,
    );
    const keys = complete ? [] : (step.keys ?? []);
    ctx.font = '500 11px ui-monospace, monospace';
    const keyLines = this.wrapText(ctx, keys.join('   ·   '), width - 40);
    const height =
      40 +
      title.length * 26 +
      10 +
      body.length * 22 +
      (keyLines.length ? 14 + keyLines.length * 17 : 0) +
      74 +
      (step.action ? 30 : 0);
    const layout = placeTutorialCallout(car, screen, height, placement);
    layout.left += screen.x;
    layout.top += screen.y;
    layout.controlsTop += screen.y;
    const { left, top } = layout;
    const opacity = state.opacity * state.opacity * (3 - 2 * state.opacity);
    layout.opacity = opacity;
    ctx.globalAlpha = opacity;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '0px';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillStyle = colors.muted;
    paintText(ctx, complete ? 'Complete' : `${state.index + 1} / ${total}`, left + 20, top + 16);
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = colors.ink;
    let y = top + 39;
    for (const line of title) {
      paintText(ctx, line, left + 20, y);
      y += 26;
    }
    y += 10;
    ctx.font = '400 14px system-ui, sans-serif';
    for (const line of body) {
      paintText(ctx, line, left + 20, y);
      y += 22;
    }
    if (keyLines.length) {
      y += 14;
      ctx.font = '500 11px ui-monospace, monospace';
      ctx.fillStyle = colors.muted;
      for (const line of keyLines) {
        paintText(ctx, line, left + 20, y);
        y += 17;
      }
    }
    if (step.action && !complete) {
      const stages = step.action.stages;
      const at = stages
        ? Math.min(stages.length - 1, Math.floor(state.progress * stages.length + 1e-6))
        : 0;
      ctx.fillStyle = colors.muted;
      ctx.font = '400 11px system-ui, sans-serif';
      paintText(
        ctx,
        stages ? `${at + 1}/${stages.length} · ${stages[at]}` : step.action.label,
        left + 20,
        top + height - 88,
        width - 40,
      );
      ctx.fillStyle = colors.line;
      ctx.fillRect(left + 20, top + height - 64, width - 40, 2);
      ctx.fillStyle = colors.accent;
      ctx.fillRect(left + 20, top + height - 64, (width - 40) * state.progress, 2);
    }
    ctx.restore();
    return layout;
  }
}
