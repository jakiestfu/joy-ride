import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test, vi } from 'vitest';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids.ts';

test('eight paint puddles under a four-tire donut with burnout spray stay within the CPU frame budget', () => {
  let seed = 42;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
  vi.stubGlobal('window', { devicePixelRatio: 2 });
  vi.stubGlobal('document', {
    createElement: () => {
      const surface = {
        clearRect() {},
        createImageData: (width, height) => ({
          data: new Uint8ClampedArray(width * height * 4),
        }),
        putImageData() {},
        drawImage() {},
        beginPath() {},
        arc() {},
        ellipse() {},
        setTransform() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        closePath() {},
        stroke() {},
        fill() {},
      };
      return { width: 0, height: 0, getContext: () => surface, remove() {} };
    },
  });
  try {
    const liquids = new GroundLiquids('medium');
    const center = { x: 400, y: 400 };
    const colors = [
      [224, 49, 57],
      [47, 158, 68],
      [25, 113, 194],
      [230, 119, 0],
    ];
    for (let index = 0; index < 8; index++) {
      const angle = (index * Math.PI) / 4;
      const point = {
        x: center.x + Math.cos(angle) * 145,
        y: center.y + Math.sin(angle) * 145,
      };
      assert.equal(
        liquids.seedShape(
          `puddle-${index}`,
          'paint',
          colors[index % colors.length],
          point,
          154,
          28,
          (sample) => ((sample.x - point.x) / 77) ** 2 + ((sample.y - point.y) / 54) ** 2 <= 1,
        ),
        true,
      );
    }
    const context = {
      save() {},
      restore() {},
      translate() {},
      scale() {},
      drawImage() {},
      fill() {},
    };
    const frameTimes = [];
    const frames = 360;
    for (let frame = 0; frame < frames; frame++) {
      const angle = frame * 0.035;
      const tires = [-0.06, -0.02, 0.02, 0.06].map((offset) => {
        const phase = angle + offset;
        return {
          point: {
            x: center.x + Math.cos(phase) * 145,
            y: center.y + Math.sin(phase) * 145,
          },
          velocity: { x: -Math.sin(phase) * 305, y: Math.cos(phase) * 305 },
          radiusPx: 9,
          slip: 0.2,
          paint: { color: 'rgb(43 110 220)', opacity: 0.8 },
        };
      });
      const started = performance.now();
      liquids.step(1 / 60, tires);
      if (frame >= 120)
        tires.forEach((tire, index) => {
          liquids.splatter(
            index,
            tire.point,
            { x: -Math.cos(angle), y: -Math.sin(angle) },
            tire.radiusPx,
            1,
            false,
            1.9,
            tire.paint,
          );
        });
      liquids.draw(context, (point) => point, 1, 1, { width: 800, height: 800 });
      if (frame >= 120) frameTimes.push(performance.now() - started);
    }
    assert.equal(frameTimes.length, 240);
    assert.ok(
      liquids.fields.some((field) => field.fluid.displaced),
      'the donut deforms paint',
    );
    assert.ok(
      liquids.fields.some((field) => field.fluid.hasSplatter),
      'the burnout leaves liquid droplets',
    );
    frameTimes.sort((a, b) => a - b);
    const p95 = frameTimes[Math.ceil(frameTimes.length * 0.95) - 1];
    const result = {
      scenario:
        'eight authored paint puddles; four tires with burnout spray; 2× pixel ratio; medium quality',
      frames: frameTimes.length,
      p50Ms: frameTimes[Math.ceil(frameTimes.length * 0.5) - 1],
      p95Ms: p95,
      maxMs: frameTimes.at(-1),
      budgetMs: 12,
      scope: 'liquid CPU simulation and rasterization; excludes DOM layout and GPU composition',
    };
    console.log(JSON.stringify(result));
    assert.ok(p95 < result.budgetMs, `paint donut CPU p95 exceeded 12 ms: ${p95.toFixed(2)} ms`);
    liquids.reset();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
