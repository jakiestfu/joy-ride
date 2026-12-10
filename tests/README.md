# Testing Joy Ride

Use Node 24 or newer. Maintenance scripts run directly as TypeScript with `node`; the option-doc generator uses the installed `tsx` runner to resolve application imports. `pnpm typecheck` checks application code, maintenance scripts, and browser fixtures without emitting files.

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

`pnpm bench:browsers --visual-only` checks vehicle shadows and focused driving across browsers, including native page controls, all focus option forms, one-time autofocus, audio preferences, Tab/Shift+Tab handoff, immediate driving during entrance, the hint shimmer sweeping through complete loops in light/dark palettes, vehicle image readiness, failure, and cancellation without placeholders, clear/exit shortcuts outside vehicle focus, and engagement start/stop, resume, timeout, duration, and disposal delivery.

The same command checks unbounded driving in all four directions on a 5,000-element
page. It verifies that distant travel keeps document and canvas dimensions bounded,
leaves fixed controls in place, preserves collision coordinates, and restores page
interaction and authored styles on return/disposal. Open
`http://127.0.0.1:5174/fixtures/virtual-camera.html` to drive that fixture manually.
Append `?paint` for twelve rounded liquid elements. The camera audit drives through
these at retina density while the page is partially visible and translated. It
checks that tire contacts occur, live liquid fields are never reseeded by camera
rounding, and viewport-owned vehicle overlays are not translated twice.

Automated regression and scene-capture fixtures live in `tests/browser/fixtures/`.
Their scripts use TypeScript and are checked by `tsconfig.scripts.json`; keep fixture
logic in `.ts` or `.tsx` files so CI catches syntax and API errors.
Browser check commands automatically start or reuse a test-only Vite server at
`http://127.0.0.1:5174/`, configured by `tests/browser/vite.config.ts`. They verify
the checkout through `/__joyride_fixtures` and close only servers they start.
Set `JR_CHROME_PATH` if Chrome is outside its standard location.

For interactive fixture work, run `node scripts/browser-fixtures.ts` and open a
fixture such as `http://127.0.0.1:5174/fixtures/scene-capture.html`. This testing
server is separate from the standard Next.js site on port 5173; neither the site
nor its static export contains test routes, HTML fixtures, or Vite middleware.

Vite fixtures and Vitest select the workspace packages' `source` export condition
to exercise current TypeScript directly. They do not require a prior library or
Next.js build. The site's normal imports instead resolve compiled `lib/` exports;
see [library resolution](../docs/package-architecture.md#library-builds-and-resolution).

| Command                         | Checks                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:pickup-shimmer`     | Pickup color, contact and distortion, world-space particles, reset/checkpoints, and frame rate. Saves `/tmp/pickup-*.png` screenshots. |
| `pnpm check:objectives:browser` | Collect, crush, break, ignite, score, and zone-step goals through live gameplay; reset, checkpoints, and configuration round-trips.    |
| `pnpm check:performance`        | CPU budgets and browser frame-rate gates for fire and destruction scenes.                                                              |

The pickup and objective fixtures also work as interactive demos. For cross-browser screenshots, see the [browser audit guide](../docs/performance/cross-browser-audit.md). For profiling, see the [performance guide](../docs/playground-performance.md).

## Scene captures

Use the installed Chrome to capture transparent vehicle PNGs; the test fixture
server starts automatically and no site server is needed:

```sh
pnpm screenshots
pnpm screenshots --theme dark --at-ms 280
pnpm screenshots --readme
pnpm screenshots --readme --once
```

The default writes `screenshots/scene-1.png` and `screenshots/scene-1-dark.png`. Both capture the same entrance at 360 ms, with real braking, smoke, tire marks, and shadows. Daytime lamps are off; night lamps are on. Brake lights work in both. The parameters are copied into the capture fixture; the homepage is independent.

The clock and random seed are fixed. Captures repeat on the same Chrome/GPU; rendering can vary between browsers and graphics drivers. `--vehicle`, `--seed`, and `--output` customize the capture; `--help` lists all options. Set `JR_CHROME_PATH` to use another Chrome executable.

Scene recipes live in [`scenes/`](../scenes/README.md); playback and recording
tools live separately in [`scripts/scenes/`](../scripts/scenes/README.md).
Use `pnpm screenshots --list`, `pnpm screenshots --scene weapons --once`, or
`pnpm screenshots --scene machine-gun,rocket --animate`. `--all` includes the original
arrival. Both themes are generated by default; outputs stay in ignored `screenshots/`.
`pnpm screenshots --scene features --once` records the eight feature scenes.
`pnpm screenshots --scene features --verify --theme light` checks initialized-world
retakes, real interaction outcomes, and independence from output FPS.
Scripted scenes use `tests/browser/fixtures/recording-capture.ts`.

The original arrival adapter remains in `tests/browser/fixtures/scene-capture.ts`. The generator exports the renderer's RGBA canvas directly, preserving soft transparency. Full-size images in `screenshots/` are ignored by Git.

`--readme` saves a cropped, transparent pair to `docs/images/` for the README's light/dark `<picture>`. The PNG fallback centers the vehicle at its captured position; the animation keeps a fixed stage so the entrance remains visible. Both use the default 360 ms scene and softly fade the outgoing beam at the right edge. It also derives the theme-aware README logo from the canonical SVG. Add `--once` to capture the same arrival at 20 frames per second until the car has stopped and all smoke has cleared. The WebP plays once and holds its final frame. Capture fails if the scene has not settled within 20 seconds, so a slow scene is never silently cut short. The WebP is used in the README, with the PNG as a fallback and as the Open Graph source. Animation encoding requires ImageMagick's `magick` command. Use `--fps` to adjust the frame rate. For the short looping variant, use `--animate` with `--animation-ms` (default 1200). Publication assets in `docs/images/` are tracked by Git; full-size captures stay in the ignored `screenshots/` folder.

## Distribution checks

`pnpm --filter @joy-ride/embed build` runs `vitest.build.config.ts` against fresh output. Distribution tests stay outside the unit suite so old or missing builds cannot affect unit results.

Every site and embed production build enforces a 230 KB (230,000 bytes) Brotli limit per JavaScript chunk, measured from emitted minified code with Node's default Brotli compression (quality 11). The Next.js site and Vite embed builds enforce that budget independently. `pnpm build:pages` also checks aggregate budgets: 900 KB gzip for embed JavaScript, 1.75 MB estimated transfer for non-audio embed files, and 700 KB gzip for the largest site chunk. Publish all adjacent chunks and assets together.

`pnpm build:package` builds the standalone CDN files and the separate npm entrypoints with React 19 peers. `pnpm check:package` verifies the packed package from an isolated install, then rebundles a consumer and checks the 230 KB Brotli limit on its emitted chunks and its startup/session/renderer static import closures. It also rejects static startup imports of the session or renderer.
