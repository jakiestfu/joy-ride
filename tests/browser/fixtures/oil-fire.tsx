import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CanvasWorld } from '@joy-ride/engine';
import { defineLiquid, liquidKind, type LiquidKind } from '@joy-ride/engine/physics';
import type { GroundLiquids } from '@joy-ride/engine/rendering';

if (new URLSearchParams(location.search).has('profile'))
  (window as typeof window & { __drivePerf?: Record<string, unknown> }).__drivePerf = {};

let kind: LiquidKind = 'custom:oil-fire-review';
const baseline = new URLSearchParams(location.search).has('baseline');
try {
  liquidKind(kind);
} catch {
  defineLiquid('oil-fire-review', { base: 'oil', burnLifetime: 18, fireSpreadMps: 3.2 });
}
try {
  liquidKind('custom:oil-fire-iridescent');
} catch {
  defineLiquid('oil-fire-iridescent', {
    base: 'iridescent-oil',
    burnLifetime: 18,
    fireSpreadMps: 3.2,
  });
}
function Review() {
  const canvas = useRef<HTMLCanvasElement>(null),
    runtime = useRef<CanvasWorld | null>(null);
  const [stats, setStats] = useState('Starting liquid field…');
  const [continuity, setContinuity] = useState('');
  const [benchmarkResult, setBenchmarkResult] = useState('');
  const [ready, setReady] = useState(false);
  const benchmark = useRef<{
    warmupAt: number;
    measuringAt: number | null;
    previous: number;
    frames: number[];
    minimumBurningFields: number;
    previousStages?: Record<string, number>;
    slowFrames: { frameMs: number; stages: [string, number][] }[];
  } | null>(null);
  const points = useRef<{ x: number; y: number }[]>([]);
  const pool = () =>
    (runtime.current!.renderer as unknown as { liquidLayer: { fields: GroundLiquids } }).liquidLayer
      .fields;
  const build = () => {
    const world = runtime.current!;
    const liquids = pool();
    liquids.reset();
    const scale = world.renderer.documentScale();
    points.current = [];
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const p = world.renderer.documentPoint({ x: -7 + t * 13, y: Math.sin(t * Math.PI) * 2 });
      points.current.push(p);
      liquids.pour(kind, p, scale, 0.12, { x: 0, y: 0 }, undefined, 'review-trail');
      liquids.step(1 / 60);
    }
    const end = points.current.at(-1)!;
    for (let i = 0; i < 75; i++) {
      liquids.pour(kind, end, scale, 0.6, { x: 0, y: 0 }, undefined, 'review-pool');
      liquids.step(1 / 30);
    }
    setContinuity('');
  };
  useEffect(() => {
    let last = 0;
    const world = new CanvasWorld(
      canvas.current!,
      { version: 1, spawn: { position: { x: 0, y: -3 } }, objects: [] },
      {
        muted: true,
        lighting: { headlights: false, taillights: false },
        onPresent: (_ctx, frame) => {
          const measurement = benchmark.current;
          const burningFields = measurement ? pool().burningMasks().length : 0;
          if (
            measurement &&
            frame.time - measurement.warmupAt >= 3000 &&
            (measurement.measuringAt !== null || burningFields >= (baseline ? 0 : 3))
          ) {
            if (measurement.measuringAt === null) {
              measurement.measuringAt = frame.time;
              console.timeStamp('JR_BENCHMARK_START');
            } else {
              measurement.minimumBurningFields = Math.min(
                measurement.minimumBurningFields,
                burningFields,
              );
              measurement.frames.push(frame.time - measurement.previous);
              const stages = (
                window as typeof window & {
                  __drivePerf?: Record<string, { ms: number }>;
                }
              ).__drivePerf;
              if (stages) {
                const current = Object.fromEntries(
                  Object.entries(stages).map(([name, timing]) => [name, timing.ms]),
                );
                if (measurement.previousStages && frame.time - measurement.previous > 20) {
                  const costs = Object.entries(current)
                    .map(
                      ([name, time]) =>
                        [name, time - (measurement.previousStages?.[name] ?? 0)] as [
                          string,
                          number,
                        ],
                    )
                    .sort((a, b) => b[1] - a[1]);
                  measurement.slowFrames.push({
                    frameMs: frame.time - measurement.previous,
                    stages: costs.slice(0, 8),
                  });
                }
                measurement.previousStages = current;
              }
              if (frame.time - measurement.measuringAt >= 5000) {
                console.timeStamp('JR_BENCHMARK_END');
                const sorted = [...measurement.frames].sort((a, b) => a - b);
                const elapsed = measurement.frames.reduce((sum, interval) => sum + interval, 0);
                const fps = (measurement.frames.length * 1000) / elapsed;
                const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
                const result = {
                  scenario: baseline
                    ? 'deposited oil trail and puddle without burning'
                    : 'deposited oil trail and puddle while burning',
                  frames: measurement.frames.length,
                  fps,
                  p50FrameMs: sorted[Math.ceil(sorted.length * 0.5) - 1],
                  p95FrameMs: p95,
                  p99FrameMs: sorted[Math.ceil(sorted.length * 0.99) - 1],
                  framesOver16_7Ms: measurement.frames.filter((interval) => interval > 16.7).length,
                  framesOver33_3Ms: measurement.frames.filter((interval) => interval > 33.3).length,
                  minimumBurningFields: measurement.minimumBurningFields,
                  pass:
                    measurement.minimumBurningFields >= (baseline ? 0 : 3) &&
                    fps >= 59.5 &&
                    p95 < 20,
                  stages: (window as typeof window & { __drivePerf?: Record<string, unknown> })
                    .__drivePerf,
                  slowFrames: measurement.slowFrames
                    .sort((a, b) => b.frameMs - a.frameMs)
                    .slice(0, 12),
                };
                setBenchmarkResult(JSON.stringify(result, null, 2));
                benchmark.current = null;
              }
            }
            measurement.previous = frame.time;
          }
          // The diagnostic readout scans every lit pixel; keep it out of measured frames.
          if (measurement || frame.time - last < 200) return;
          last = frame.time;
          const liquids = pool();
          const masks = liquids.burningMasks();
          const cells = masks.reduce(
            (sum, mask) => sum + mask.alpha.reduce((n, a) => n + (a > 0 ? 1 : 0), 0),
            0,
          );
          const stages = (
            window as typeof window & {
              __drivePerf?: Record<string, { ms: number; count: number; max: number }>;
            }
          ).__drivePerf;
          const hot = stages
            ? Object.entries(stages)
                .sort((a, b) => b[1].ms - a[1].ms)
                .slice(0, 16)
                .map(([name, timing]) => `${name} ${Math.round(timing.ms)}ms/${timing.count}`)
                .join(' · ')
            : '';
          setStats(
            `Liquid field: active · Burning surfaces: ${masks.length} · Lit pixels: ${cells} · FPS: ${frame.fps} · ${hot}`,
          );
        },
      },
    );
    runtime.current = world;
    world.renderer.setSurfaceTone('light');
    build();
    setReady(true);
    return () => {
      world.dispose();
      runtime.current = null;
    };
  }, []);
  return (
    <>
      <canvas
        ref={canvas}
        style={{ width: '100vw', height: '100vh', display: 'block', background: '#efeee8' }}
      />
      <header
        style={{
          position: 'fixed',
          top: 12,
          left: 16,
          font: '13px system-ui',
          background: '#ffffffed',
          padding: 16,
          borderRadius: 8,
        }}
      >
        <strong>Oil trail and full-surface fire · 18 second fuel lifetime</strong>
        <div style={{ display: 'flex', gap: 8, margin: '12px 0', flexWrap: 'wrap', maxWidth: 550 }}>
          <button disabled={!ready} onClick={build}>
            Reset oil
          </button>
          <button disabled={!ready} onClick={() => pool().igniteAt(points.current[8], 20)}>
            Ignite trail
          </button>
          <button disabled={!ready} onClick={() => pool().igniteAt(points.current.at(-1)!, 20)}>
            Ignite puddle
          </button>
          <button
            disabled={!ready}
            onClick={() => {
              build();
              if (!baseline) pool().igniteAt(points.current.at(-1)!, 20);
              if (new URLSearchParams(location.search).has('profile'))
                (window as typeof window & { __drivePerf?: Record<string, unknown> }).__drivePerf =
                  {};
              benchmark.current = {
                warmupAt: performance.now(),
                measuringAt: null,
                previous: 0,
                frames: [],
                minimumBurningFields: baseline ? 0 : 3,
                slowFrames: [],
              };
              setBenchmarkResult(
                baseline
                  ? 'Warming up the unlit oil fields, then measuring for 5 seconds…'
                  : 'Waiting for all three oil fields to burn, then measuring for 5 seconds…',
              );
            }}
          >
            Measure burning FPS
          </button>
          <button
            disabled={!ready}
            onClick={() => {
              kind = 'custom:oil-fire-iridescent';
              build();
            }}
          >
            Use iridescent oil
          </button>
          <button
            disabled={!ready}
            onClick={() => {
              for (let i = 0; i < 150; i++) pool().step(1 / 30);
            }}
          >
            Advance fuel 5 seconds
          </button>
          <button
            disabled={!ready}
            onClick={() => {
              const state = pool() as unknown as {
                fields: { fluid: { captureFuel: () => Float32Array } }[];
                fireTime: number;
              };
              const wet = state.fields.reduce(
                (n, f) =>
                  n + f.fluid.captureFuel().reduce((sum, d) => sum + (d > 0.035 ? 1 : 0), 0),
                0,
              );
              setContinuity(
                `Fuel time: ${state.fireTime.toFixed(1)}s · Wet pixels: ${wet} · Fields: ${state.fields.length}`,
              );
            }}
          >
            Inspect fuel
          </button>
          <button
            disabled={!ready}
            onClick={() => {
              const missing = points.current.filter(
                (p) => pool().densityAt(kind, p) < 0.115,
              ).length;
              setContinuity(
                `${points.current.length - missing}/${points.current.length} trail samples connected`,
              );
            }}
          >
            Check continuity
          </button>
        </div>
        <output>{stats}</output>
        <pre id="fire-benchmark" role="status">
          {benchmarkResult}
        </pre>
        <p>{continuity}</p>
        <small>WASD to drive · 1 to pour · 3 for flames</small>
      </header>
    </>
  );
}
const root = createRoot(document.getElementById('root')!);
root.render(<Review />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
