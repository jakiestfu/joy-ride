import type { Vec2 } from '../vehicle/simulation';
import type { TutorialTheme } from './tutorial-callout';

/** Plain themed ground. Host levels supply their own geometry and scenery. */
export class TutorialGround {
  draw(
    ctx: CanvasRenderingContext2D,
    _scroll: Vec2,
    viewport: { width: number; height: number },
    theme: TutorialTheme,
  ) {
    ctx.fillStyle = theme === 'dark' ? '#171b1d' : '#fafbfc';
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  }
}
