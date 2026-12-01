import { useEffect, useRef } from 'react';
import { Debris, drawDebris, type DebrisKind } from '@joy-ride/engine/debris';

/** A magnified view of the real procedural material, using its normal physics and painter. */
export function DebrisSpecimen({
  kind,
  pulse,
  dark,
}: {
  kind: DebrisKind;
  pulse: number;
  dark: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<{ gust: () => void } | null>(null);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const debris = new Debris();
    const handle = debris.scatter(
      { x: 0, y: 0, width: 0, height: 0 },
      {
        amount: 1,
        kinds: [kind],
        spread: 0,
        seed: 17,
        wind: { x: 0, y: 0 },
      },
    );
    const p = debris.particles[0];
    const gust = () => {
      handle.reset();
      handle.gust({ x: 240, y: 100 });
    };
    source.current = { gust };
    let visible = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(element);
    let frame = 0,
      previous = 0;
    const paint = (time: number) => {
      const seconds = previous ? Math.min(0.05, (time - previous) / 1000) : 0;
      previous = time;
      if (visible) {
        debris.step(seconds);
        const particle = debris.particles[0];
        const ratio = Math.min(3, window.devicePixelRatio || 1);
        const width = 160,
          height = 90;
        if (element.width !== width * ratio || element.height !== height * ratio) {
          element.width = width * ratio;
          element.height = height * ratio;
        }
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);
        // Keep the material in view as it travels; only the specimen is magnified.
        const scale = 2.8;
        ctx.translate(width / 2, height / 2 + 4);
        ctx.scale(scale, scale);
        ctx.translate(-particle.x, -particle.y + Math.max(0, particle.z) * 0.22);
        const viewport = { x: particle.x - 100, y: particle.y - 100, width: 200, height: 200 };
        drawDebris(ctx, debris.particles, viewport, dark, 'ground');
        drawDebris(ctx, debris.particles, viewport, dark, 'air');
      }
      frame = requestAnimationFrame(paint);
    };
    // Stable, distinct material orientation at rest; animation is only triggered by a gust.
    p.angle = kind === 'paper' ? -0.22 : 0.4;
    frame = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      source.current = null;
      handle.dispose();
    };
  }, [kind, dark]);
  useEffect(() => {
    if (pulse) source.current?.gust();
  }, [pulse]);
  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="w-full h-[90px] object-contain shrink-0 max-[760px]:h-19"
    />
  );
}
