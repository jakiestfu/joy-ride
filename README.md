<div align="center">

<a href="https://jakiestfu.github.io/joy-ride/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/joy-ride-logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="packages/ui/assets/joy-ride-logo.svg">
    <img src="packages/ui/assets/joy-ride-logo.svg" alt="Joy Ride" width="220">
  </picture>
</a>

# The page less traveled.

A browser toy for vehicular misconduct. Add one script and turn your page into a playground.

Joy Ride combines a fixed-step vehicle simulation, Canvas 2D rendering, and WebGL2 effects. It reads marked DOM elements as scenery and interactive objects, drawing destructible text and images on canvas. Smoke, fire, and pickup refraction run on the GPU.

[![npm version](https://img.shields.io/npm/v/@joy-ride%2Fjoy-ride?logo=npm)](https://www.npmjs.com/package/@joy-ride/joy-ride)
[![npm downloads](https://img.shields.io/npm/dm/@joy-ride%2Fjoy-ride)](https://www.npmjs.com/package/@joy-ride/joy-ride)
[![TypeScript definitions](https://img.shields.io/npm/types/@joy-ride%2Fjoy-ride)](packages/ui/src/documentation/api.md#public-typescript-contracts)
[![CI](https://img.shields.io/github/actions/workflow/status/jakiestfu/joy-ride/website-deployment.yml?branch=main&label=CI)](https://github.com/jakiestfu/joy-ride/actions/workflows/website-deployment.yml)
[![Performance](https://img.shields.io/github/actions/workflow/status/jakiestfu/joy-ride/performance.yml?branch=main&label=performance)](https://github.com/jakiestfu/joy-ride/actions/workflows/performance.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE.md)

---

[Play the demo](https://jakiestfu.github.io/joy-ride/) · [API guide](packages/ui/src/documentation/api.md) · [Documentation map](docs/README.md)

---

<a href="https://jakiestfu.github.io/joy-ride/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/scene-1-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/scene-1.png">
    <img src="docs/images/scene-1.png" alt="A Porsche skidding into Joy Ride, with glowing brake lights, tire smoke, and fresh skid marks. Play the demo." width="1120">
  </picture>
</a>

</div>

## Add it to a page

```html
<h1
  data-jr-breakable
  data-jr-burnable
>
  Make a mess.
</h1>
<div
  data-jr-solid
>
  A wall
</div>
<div
  data-jr-liquid="paint"
>
  Paint
</div>

<script
  type="module"
  src="https://unpkg.com/@joy-ride/joy-ride@latest/embed.js"
  data-jr-mount
></script>
```

The script starts automatically. Drive with **WASD** or the arrow keys, and click the car to change vehicles and settings.

## Use JavaScript

```sh
npm install @joy-ride/joy-ride
```

The npm package uses your app's React 19 and React DOM 19 through peer dependencies. Its browser session, renderer, and pause menu load through runtime imports so application bundlers can keep them in separate chunks. CDN scripts bundle their own React and work without an installed framework.

```ts
import JoyRide from '@joy-ride/joy-ride';

const ride = JoyRide.mount({
  game: { quality: 'high', vehicleDestructible: false },
  dialog: { showGameSettings: false },
});
await ride.ready;
```

Game settings control visuals, sound, performance, and playground rules. Dialog settings control the embedded UI. Hiding Settings still allows vehicle switching and driving.

Mount on the client after your page elements exist. Call `ride.dispose()` when the page or component is removed.

## Make it yours

- [Page objects](packages/ui/src/documentation/api.md#page-objects): make elements breakable, movable, crushable, or paintable.
- [Objectives](packages/ui/src/documentation/api.md#objectives): collect pickups, crush or break targets, ignite objects, and reach a score.
- [Settings](packages/ui/src/documentation/api.md#settings): configure sound, tools, lighting, and the vehicle hint.
- [Script options](packages/ui/src/documentation/api.md#script-tag-options): choose an arrival target, apply presets, or handle page navigation.
- [Advanced integrations](packages/ui/src/documentation/api.md#advanced-integrations): use your own interface or canvas.

## Develop locally

Use Node 24 or newer.

```sh
corepack pnpm install
corepack pnpm dev
```

Open `http://127.0.0.1:5173/`. Run `corepack pnpm check` for tests and performance checks, or `corepack pnpm build` for the production site. Run `pre-commit install` once to enable commit checks.

For vehicle tuning and JSON import/export, run `pnpm run vehicle-editor`. See the [vehicle editor guide](docs/vehicle-editor.md).

For transparent vehicle scene PNGs, run `pnpm screenshots`; its independent test fixture server starts automatically. Add `--readme` to refresh the framed README images. See [scene captures](tests/README.md#scene-captures) for options.

The site uses Next.js App Router with a static export. Its [Open Graph image](apps/site/src/app/opengraph-image.tsx) uses `next/og` and the dark README scene, and is generated automatically during the site build. Run `pnpm sync:audio` after adding or removing audio files so both the Next.js site and Vite game bundles use the same asset manifest.

For contributor details, see the [package map](docs/package-architecture.md), [testing guide](tests/README.md), [audio guide](packages/game/src/assets/audio/README.md), and [publishing guide](docs/npm-publishing.md).

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup, project boundaries, and checks. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities through the [security policy](SECURITY.md).

The CI badge reflects the **Website deployment** workflow, which runs `pnpm check:ci` before building the site. The separate **Performance** workflow runs CPU performance gates. GPU frame-rate checks run in a suitable local graphics environment; see the [testing guide](tests/README.md).

## AI usage

This project was developed with Codex as a coding collaborator, contributing to implementation, refactoring, testing, and documentation. A human maintainer directed the work, made design decisions, and reviewed the output. The project's direction and responsibility for released changes remain with its human maintainer.

## License

Joy Ride is released under the [MIT License](LICENSE.md). Bundled third-party code keeps its own license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
