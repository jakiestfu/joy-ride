# Architecture performance evaluation

The [article benchmark](article-benchmark.md) records algorithmic fixes made earlier that removed per-letter text painting, full-page remeasurement, and O(N) contact scans. This evaluation asks a different question: are there structural costs, built into how frames are composed, simulated, or handed to the GPU, that a different approach would avoid? The target is 60 FPS on integrated-GPU laptops at DPR 2.

## Method

CPU throttling slows only the page's main thread, so it cannot reveal GPU, raster, or compositor costs. Two GPU-side measurements were added:

- **Per-thread busy time.** With `--trace`, the browser runner reports `threadBusyMsPerFrame` for the main thread (`CrRendererMain`), the GPU process (`CrGpuMain`), and the compositor threads. Each value is the union of that thread's task intervals inside the fixture's measurement window, divided by main frames. Every fire and paint fixture now marks its window with `JR_BENCHMARK_START` and `JR_BENCHMARK_END`. `--window=idle` moves the article's markers to its parked phase.
- **A weak-GPU proxy.** `--swiftshader` runs Chrome's software GPU, which makes fill, blending, and composition costs visible as GPU-process time. Its absolute numbers are far slower than any real integrated GPU, so compare SwiftShader runs only with each other.

Two draw counters and one timer were added to the engine:

- `composited megapixels`: each full-viewport WebGL canvas copied into the scene.
- `registry invalidations`.
- `fire.align`: a GPU timer label on field realignment.

Hardware runs used an Apple M1 Max in headless Chrome at 1728 × 1000 and DPR 2. SwiftShader runs used 1280 × 720 and DPR 1. Each experiment below was a temporary dev-only toggle, measured and then removed; its description is enough to recreate it.

## Results

GPU is GPU-process busy time per frame, in milliseconds. The fragment scene is the 1,564-fragment breakable fixture.

| Experiment       | What was changed                                                                              | Result                                                                                                                                | Decision                                 |
| ---------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| E0 baseline (HW) | —                                                                                             | GPU 2.66 article, 1.95 oil fire, 3.81 fragments; main 3.6, 2.3, 7.9 (tracing inflates main)                                           | —                                        |
| E1a              | Fluid contexts without `preserveDrawingBuffer`                                                | GPU 2.67, 2.07, 3.90: unchanged                                                                                                       | Not shipped                              |
| E1b              | Fire and smoke as separate fixed canvases composited by the browser, with no `drawImage` copy | HW 2.94, 2.00, 3.48; SwiftShader oil 91 → 82, inside a ±10% noise band (E7's no-op run at DPR 1 also measured 83)                     | Layer rework not justified               |
| E7               | Main canvas capped at DPR 1                                                                   | HW 2.60, 1.86, 3.79: unchanged                                                                                                        | Lower-resolution 2D layers not justified |
| E4               | Presentation skipped while parked                                                             | HW GPU 0.82 → 0.06 and main 1.80 → 1.03; SwiftShader GPU 11.1 → 0.14                                                                  | Power saving only; deferred              |
| E3               | Effects candidates for a slower clock (profiles at 4× CPU)                                    | About 5% of main-thread time in the article and 12% in the fragment scene, mostly `advanceDomTextFire`; halving their rate saves 3–6% | Clock split not justified                |
| E5               | Registry invalidations                                                                        | 3 per 5 s fire phase, all from artwork events; no steady-state rescans                                                                | No change needed                         |
| E8               | CPU fire-mask rasterization (profiles at 4× CPU)                                              | About 10% of main-thread time in the fragment scene, roughly 1.5 ms per solve; GPU `fire.mask` 0.9 ms                                 | Only together with GPU fragments         |
| Fluid quality    | Medium or high forced to low                                                                  | SwiftShader oil fire: GPU 86 → 41, FPS 11.6 → 24.4. HW: unchanged                                                                     | **Built: quality governor**              |
| Display reuse    | Skip the display pass when no solve ran since the last one                                    | HW: 27% fewer display passes, about 0.2 ms per frame, and only while the camera is still                                              | Not worth the staleness risk             |
| Alignment        | Realign fields only at solves                                                                 | 12–46 realignments per 5 s; 0.1 ms HW, 5.3 ms SwiftShader                                                                             | Not a lever                              |

E6, sharing one WebGL context through `transferToImageBitmap`, was not run. It only matters for consolidating contexts into layers, and E1b already ruled layers out.

## Findings

1. **Composition is not the bottleneck.** Neither fast hardware nor the weak-GPU proxy pays measurably for drawing everything into one Canvas2D, for copying WebGL canvases into it, or for its resolution. Splitting the overlay into compositor layers would be a large, risky rework with no measured payoff.
2. **On a weak GPU, the fluid solver dominates.** In the SwiftShader article fire phase, smoke, fire, and their display passes account for about half of GPU time; Canvas2D raster is the rest. Dye-resolution passes (injection, advection, display) cost more than the pressure solve. On the M1 Max the same passes are bound by per-pass overhead, so resolution barely matters there. That contrast points to adapting at runtime rather than lowering quality everywhere.
3. **The 120 Hz step is not a structural cost.** The work that does not need 120 Hz is a small share of the step.
4. **Destruction rendering is the remaining CPU-bound path.** The 1,564-fragment scene is bound by per-piece Canvas2D draws and burn bookkeeping. GPU-instanced fragments, with fire injected from the same instances, remain the only approach that removes both. Each embed would need to share a WebGL context to keep the context count down.
5. **Defaults matter.** The session default quality is `high`, which sizes fire dye up to 2,304 px at DPR 2.

## Built: fluid quality governor

`FluidQualityGovernor` (`packages/engine/src/rendering/fluid/fluid-quality-governor.ts`) lowers smoke, fire, and ghost quality below the configured level, one step at a time.

- **When it steps down:** a fluid field is running, at least 8 frames within 2 s exceed 1.5 × a 60 Hz frame, and those frames' main-thread work stayed under 80% of the budget. Steady 30 FPS therefore counts; a 120 Hz display presenting at 60 FPS does not.
- **When it steps up:** after 10 s without misses while fluids run. A step down within 5 s of a step up doubles the next wait, up to 120 s.
- **What it never does:** raise quality above the configured level.
- **What it leaves alone:** liquid fields, which are CPU-side, keep the configured quality.

Quality changes keep the live field, because resizing copies velocity and dye. Renderer checkpoints store the governed limit so restored fields keep their captured size; older checkpoints restore ungoverned. Each change records `fluid quality limit <level>` in the draw counters.

Results:

- **SwiftShader oil fire:** 11.6 → 33 FPS, with GPU time per frame 86 → 30 ms.
- **M1 Max at DPR 2:** the governor never engaged, and the article, oil-fire, and fragment gates all pass.

`tests/fluid-quality-governor.test.mjs` covers steady 60 FPS, GPU-bound and CPU-bound overload, inactive fluids, a 120 Hz display presenting at 60 FPS, recovery, failed step-ups, the configured ceiling, checkpoint restore, and isolated hitches.

## Deferred, with reasons

- **Compositor layers and context consolidation:** E1b and E7 showed no measurable gain.
- **Idle presentation skip:** it saves power, not frame rate under load, and needs a reliable "nothing changed" signal across about a dozen effect owners.
- **Effects clock split:** E3 measured at most 6% to gain.
- **GPU fragments:** the right fix for the fragment stress scene, but it needs a shared WebGL context and a struct-of-arrays fragment store. Revisit if scenes with thousands of loose pieces matter.
- **Region-bounded fluid fields:** field size depends on the longest side, not the viewport, and resolution is not the cost on fast GPUs.
- **Workers:** liquids already hold 60 FPS at 4× CPU.

A real integrated-GPU laptop in headed Chrome remains the definitive check. SwiftShader shows which costs scale with a weaker GPU, not by how much.

## Reproduce

```sh
node scripts/browser-performance-benchmark.ts --article --dpr=2 --viewport=1728x1000 --trace
node scripts/browser-performance-benchmark.ts --gpu --swiftshader --trace
node scripts/browser-performance-benchmark.ts --article --window=idle --swiftshader --trace
```
