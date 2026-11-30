# Testing Joy Ride

Use Node 24 or newer. Maintenance scripts run directly as TypeScript with `node`; the option-doc generator uses the installed `tsx` runner to resolve application imports. `pnpm typecheck` checks both application code and scripts without emitting files.

## Everyday checks

| Command                                                           | Use it to                                                                              |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm test`                                                       | Watch tests while editing. Add a name to focus a suite, such as `pnpm test css-color`. |
| `pnpm test:run`                                                   | Run all unit tests once.                                                               |
| `pnpm check`                                                      | Check versions, types, lint, unused code, tests, and CPU/browser performance budgets.  |
| `pnpm check:ci`                                                   | Run the same checks with CPU performance gates only.                                   |
| `pnpm check:liquid`, `pnpm check:debris`, `pnpm check:objectives` | Run a focused group. See `package.json` for others.                                    |

Tests use native imports, Node assertions or Vitest matchers, and `vi.stubGlobal` / `vi.spyOn` for browser and audio substitutes. Vitest restores these after each test. Files run separately and serially so Canvas and CPU benchmarks do not compete for a core.

## Browser checks

Use the site server at `http://127.0.0.1:5173/`. Reuse it if running; otherwise start `pnpm dev`. Automated regression and scene-capture fixtures live in `packages/ui/tests/browser/fixtures/`. Set `JR_CHROME_PATH` if Chrome is outside its standard location.

| Command                         | Checks                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:pickup-shimmer`     | Pickup color, contact and distortion, world-space particles, reset/checkpoints, and frame rate. Saves `/tmp/pickup-*.png` screenshots. |
| `pnpm check:objectives:browser` | Collect, crush, break, ignite, score, and zone-step goals through live gameplay; reset, checkpoints, and configuration round-trips.    |
| `pnpm check:performance`        | CPU budgets and browser frame-rate gates for fire and destruction scenes.                                                              |

The pickup and objective fixtures also work as interactive demos. For cross-browser screenshots, see the [browser audit guide](../docs/performance/cross-browser-audit.md). For profiling, see the [performance guide](../docs/playground-performance.md).

## Scene captures

With `pnpm dev` running on port 5173, use the installed Chrome to capture transparent vehicle PNGs:

```sh
pnpm screenshots
pnpm screenshots --theme dark --at-ms 280
pnpm screenshots --readme
```

The default writes `screenshots/scene-1.png` and `screenshots/scene-1-dark.png`. Both capture the same entrance at 360 ms, with real braking, smoke, tire marks, and shadows. Daytime lamps are off; night lamps are on. Brake lights work in both. The parameters are copied into the capture fixture; the homepage is independent.

The clock and random seed are fixed. Captures repeat on the same Chrome/GPU; rendering can vary between browsers and graphics drivers. `--vehicle`, `--seed`, and `--output` customize the capture; `--help` lists all options. Set `JR_CHROME_PATH` to use another Chrome executable.

Add future scene recipes in `packages/ui/tests/browser/fixtures/scene-capture.ts`. The generator exports the renderer's RGBA canvas directly, preserving soft transparency. Full-size images in `screenshots/` are ignored by Git.

`--readme` saves a cropped, transparent pair to `docs/images/` for the README's light/dark `<picture>`. This frame is tuned for the default 360 ms scene and softly fades the outgoing beam at its right edge. It also derives the dark README logo from the canonical SVG. Publication assets in `docs/images/` are tracked by Git; full-size captures stay in the ignored `screenshots/` folder.

## Distribution checks

`pnpm --filter @joy-ride/embed build` runs `vitest.build.config.ts` against fresh output. Distribution tests stay outside the unit suite so old or missing builds cannot affect unit results.

Every site and embed production build enforces a 230 KB (230,000 bytes) Brotli limit per JavaScript chunk, measured from emitted minified code with Node's default Brotli compression (quality 11). Both builds share React vendor and rendering chunk boundaries; the pause menu and documentation remain deferred. `pnpm build:pages` also checks aggregate budgets: 900 KB gzip for embed JavaScript, 1.75 MB estimated transfer for non-audio embed files, and 700 KB gzip for the largest site chunk. Publish all adjacent chunks and assets together.

`pnpm build:package` builds the standalone CDN files and the separate npm entrypoints with React 19 peers. `pnpm check:package` verifies the packed package from an isolated install, then rebundles a consumer and checks the 230 KB Brotli limit on its emitted chunks and its startup/session/renderer static import closures. It also rejects static startup imports of the session or renderer.
