# Cross-browser visual and performance audit

Run the same Vite fixtures in Playwright's Chromium, Firefox, and WebKit engines:

```sh
pnpm exec playwright install chromium firefox webkit
node scripts/cross-browser-audit.ts
```

The runner reuses this checkout's test fixture server at `http://127.0.0.1:5174/` when it is present. Otherwise it starts Vite with `tests/browser/vite.config.ts` on that strict port and closes it when finished. It refuses to run if another project owns port 5174. The Next.js site runs separately and is not required. Use `--visual-only` for the quick shadow and focused-driving regression checks, `--browsers=firefox,webkit` to narrow a run, and `--output=/path/to/report` to retain separate reports. By default, reports go to the system temporary directory. On a Mac with installed Google Chrome, `--browsers=chrome,firefox,webkit` includes the branded browser's actual graphics backend. The default bundled headless Chromium may use SwiftShader software rendering.

`report.json` records the browser version, user agent, GPU renderer, exact viewport and DPR, the shadow's measured alpha falloff, and the article fixture's idle, driving, and fire frame intervals and rendering counters. The runner also saves one car-shadow screenshot per browser. The focus fixture exercises the public embed with boolean and hint options, autofocus, muted audio, native controls, keyboard handoff, immediate driving during entrance, global clear/exit shortcuts, and engagement sessions across focus changes, inactivity, resuming play, and disposal. A focus regression, hard shadow, invalid workload, missing image, or page error fails the command. Performance numbers are reported without a cross-machine FPS gate; use the same hardware and browser mode for before/after comparisons.

The shadow fixture calls the production `createVehicleShadow` function with the Porsche image. It measures the cached **soft** shadow's 10%-to-90% alpha transition on both sides, not just the CSS or a screenshot. This caught WebKit drawing a 1-pixel hard edge because its Canvas 2D context lacks `filter`. The shadow bake now uses an offset `shadowBlur` when `filter` is absent, so the opaque source remains outside the canvas while its soft shadow lands inside. The WebKit transition is now 15/14 pixels, matching the other engines. An interim pixel-readback fallback cost 98–129 ms for a cold bake; the final offset-shadow method took about 3 ms. The visual check is configured for pushes and pull requests in `.github/workflows/browser-checks.yml` without uploading artifacts.

## Measured on Apple M1 Max, 1280 × 720, DPR 1

The fixed article contains 3,427 pushable glyphs, two native images, and 147 peak burning fragments. All three browser runs validated that workload. The table shows the first run on one machine; it is not a promise for other hardware.

| Browser                | Idle FPS | Driving FPS | Fire FPS | Fire p95 frame | Fire missed frames | Soft shadow edge |
| ---------------------- | -------: | ----------: | -------: | -------------: | -----------------: | ---------------: |
| Google Chrome 158      |     60.0 |        60.0 |     59.8 |        16.8 ms |                  1 |         15/16 px |
| Playwright Firefox 159 |     60.0 |        59.8 |     60.0 |        16.7 ms |                  0 |         15/14 px |
| Playwright WebKit 27.2 |     59.8 |        60.0 |     60.1 |          18 ms |                  0 |         15/14 px |

Google Chrome used ANGLE Metal on the M1 Max and supplied WebGL GPU timings. The largest fire timings were `fire.pressure` at 0.66 ms p95 and `fire.display` at 0.46 ms p95. Firefox and WebKit did not expose the timer-query extension in these runs, so their GPU stage times are unknown. Firefox spent about 2.4 seconds of the five-second fire window inside `renderer.render`, including 1.3 seconds in `flame.draw` and 0.8 seconds in `dom.pieces.draw`; it still presented almost every frame on time, but has less CPU headroom in this scene. A second run reached 60 FPS in all three fire phases, though Firefox's idle phase had two missed frames and WebKit's idle phase had one missed frame in the first run. The fixture's existing `frameBudgetPass` is tuned to Chrome's 17.2 ms p95 timestamp threshold. WebKit reports integer-millisecond frame timestamps and measured 18–19 ms p95 while averaging 60 FPS, so that flag is not a valid cross-browser pass/fail test.

The added `fire.displayWebgl` and `fire.compositeCanvas` timings narrow Firefox's cost. In a follow-up run with 58.6 fire FPS, WebGL display commands took 14 ms total over 296 draws while copying the WebGL canvas into the 2D scene took 1,527 ms and caused seven missed frames. Disabling WebGL drawing-buffer preservation cut that copy only modestly in one run, so the setting remains unchanged. A future Firefox optimization should avoid or pipeline this WebGL-to-Canvas2D transfer, then verify the rendered fire and repeat the benchmark. A bundled Chromium run reported about 10 fire FPS with **SwiftShader**, while installed Chrome on the same machine reported 59.8 FPS with Metal. Treat software-GPU results as a separate diagnostic class.

For a slow browser, first compare the `environment.gpuRenderer`, `workloadValid`, FPS distribution, and `fire.stages` in the JSON. Use the existing Chrome trace option for Chrome, Firefox Profiler for Gecko, or Safari Web Inspector for WebKit to locate browser-internal stalls. Shared CI runners are suitable for deterministic visual checks; repeat performance measurements on a stable, GPU-backed machine.
