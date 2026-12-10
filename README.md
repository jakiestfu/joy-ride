<div align="center">

<a href="https://jakiestfu.github.io/joy-ride/">
  <img src="https://raw.githubusercontent.com/jakiestfu/joy-ride/main/docs/images/joy-ride-logo.svg" alt="Joy Ride" width="220">
</a>

# The page less traveled.

A browser toy for vehicular misconduct. Add one script and turn your page into a playground.

Joy Ride combines a fixed-step vehicle simulation, Canvas 2D rendering, and WebGL2 effects. It reads marked DOM elements as scenery and interactive objects, drawing destructible text and images on canvas. Smoke, fire, and pickup refraction run on the GPU.

[![npm version](https://img.shields.io/npm/v/@joy-ride%2Fgame?logo=npm)](https://www.npmjs.com/package/@joy-ride/game)
[![npm downloads](https://img.shields.io/npm/dm/@joy-ride%2Fgame)](https://www.npmjs.com/package/@joy-ride/game)
[![TypeScript definitions](https://img.shields.io/npm/types/@joy-ride%2Fgame)](packages/ui/src/documentation/api.md#public-typescript-contracts)
[![CI](https://img.shields.io/github/actions/workflow/status/jakiestfu/joy-ride/website-deployment.yml?branch=main&label=CI)](https://github.com/jakiestfu/joy-ride/actions/workflows/website-deployment.yml)
[![Performance](https://github.com/jakiestfu/joy-ride/actions/workflows/performance.yml/badge.svg?branch=main&event=push)](https://github.com/jakiestfu/joy-ride/actions/workflows/performance.yml?query=branch%3Amain+event%3Apush)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE.md)

---

[Play](https://jakiestfu.github.io/joy-ride/) · [API guide](packages/ui/src/documentation/api.md) · [Documentation map](docs/README.md)

---

<a href="https://jakiestfu.github.io/joy-ride/">
  <picture>
    <source media="(prefers-color-scheme: dark)" type="image/webp" srcset="docs/images/scene-1-dark.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/scene-1-dark.png">
    <source type="image/webp" srcset="docs/images/scene-1.webp">
    <img src="docs/images/scene-1.png" alt="A Porsche skidding into Joy Ride, with glowing brake lights, tire smoke, and fresh skid marks. Play." width="1120">
  </picture>
</a>

</div>

## Features

- Drifting, donuts, burnouts, and boosting
- Skid marks, colored tire tracks, and directional splatter
- Fluid smoke, fire, and explosions
- Synthesized engine sounds, gear changes, exhaust pops, and horns
- Configurable vehicles, handling, sounds, and weapon loadouts
- Machine guns, rockets, flamethrowers, oil slicks, and ghost mode
- Custom liquids and paintable elements with color mixing
- Breakable, burnable, movable, and crushable text, images, and elements
- Pickups, objectives, scoring, and parking challenges
- Drive-over buttons, switches, and timed triggers
- Headlights, brake lights, underglow, and automatic light/dark adaptation
- Slow motion with synchronized sound
- Custom HUD readouts and keyboard/touch controls

## Simulations

- Tire grip, slip, heat, and weight transfer
- Collision impulses, friction, and vehicle body deformation
- GPU fluid dynamics for smoke and flames, including vehicle wakes
- Tire-driven liquid deformation, pigment mixing, and paint transfer
- Fire ignition, spread, fuel consumption, and burning objects
- Engine and drivetrain dynamics: RPM, clutch engagement, gear shifts, and turbo response
- Projectile motion and sparks that bounce off surfaces
- Wind and vehicle wakes that lift, curl, tumble, and settle paper and leaves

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
  src="https://unpkg.com/@joy-ride/game@latest/embed.js"
  data-jr-mount
></script>
```

The script starts automatically. Drive with **WASD** or the arrow keys, and click the car to change vehicles and settings.

## Use JavaScript

```sh
pnpm add @joy-ride/game
yarn add @joy-ride/game
npm install @joy-ride/game
```

The JavaScript entry bundles its own React and React DOM. It works in a plain
JavaScript application without installing a framework and starts only when you
call `mount()`.

```ts
import { mount } from '@joy-ride/game';

const ride = mount({
  game: { quality: 'high', vehicleDestructible: false },
  dialog: { showGameSettings: false },
});

await ride.ready;

// Call ride.dispose() when the host view is removed.
```

Game settings control visuals, sound, performance, and playground rules. Dialog
settings control the embedded UI. Mount on the client after page elements exist.

## Use React

Use the React entry in an application with React 19 and React DOM 19. It shares
the application's React runtime and owns mounting and cleanup.

```tsx
'use client';

import { JoyRide } from '@joy-ride/game/react';

export const JoyRideExperience = () => (
  <JoyRide
    initialOptions={{
      game: { quality: 'high', vehicleDestructible: false },
      dialog: { showGameSettings: false },
    }}
  />
);
```

The CDN, JavaScript, and React integrations use the same mount configuration and
controller. Choose one integration per page. React's `settings` prop applies live
`game` and `dialog` updates; `initialOptions` is read when the component mounts.
Use a new React `key` to replace the authored setup. See the
[React reference](packages/ui/src/documentation/api.md#react) for controller refs,
readiness, and errors.

Use `<JoyRide preset="sfw" initialOptions={…} />` for safe-for-work defaults. Explicit
initial options override the preset; changing either requires a new component key.

Import `@joy-ride/game` for self-contained JavaScript or `@joy-ride/game/react`
for a React application. React and React DOM are optional peers at the package
level, so the root import does not require them.

## Make it yours

- [Page objects](packages/ui/src/documentation/api.md#page-objects): make elements breakable, movable, crushable, or paintable.
- [Objectives](packages/ui/src/documentation/api.md#objectives): collect pickups, crush or break targets, ignite objects, and reach a score.
- [Accessibility](packages/ui/src/documentation/api.md#accessibility): focus-scoped driving, autofocus, and embedding guidance.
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

Use the [vehicle creator](https://jakiestfu.github.io/joy-ride/vehicle-creator/) to upload artwork, tune handling, test drive your edits, and copy ready-to-use JavaScript. It also runs at `/vehicle-creator/` during local development. See the [creator guide](docs/vehicle-editor.md).

For transparent vehicle scene PNGs, run `pnpm screenshots`; its independent test fixture server starts automatically. Run `pnpm screenshots --readme --once` to refresh both the framed README stills and one-shot WebP scenes in one pass. The animation ends after the car stops and the smoke clears. See [scene captures](tests/README.md#scene-captures) for options.

The site uses Next.js App Router with a static export. Its [Open Graph image](apps/site/src/app/opengraph-image.tsx) uses `next/og` and the dark README scene, and is generated automatically during the site build. Approved audio lives in `packages/engine/src/assets/audio/default/`. Builds check prepared loops automatically; run `pnpm sync:audio` after adding or removing recordings to refresh the shared asset registry.

For contributor details, see the [package map](docs/package-architecture.md), [testing guide](tests/README.md), [audio guide](packages/engine/src/assets/audio/README.md), and [publishing guide](docs/npm-publishing.md).

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup, project boundaries, and checks. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities through the [security policy](SECURITY.md).

The CI badge reflects the **Website deployment** workflow, which runs `pnpm check:ci` before building the site. The separate **Performance** workflow runs CPU performance gates. GPU frame-rate checks run in a suitable local graphics environment; see the [testing guide](tests/README.md).

## AI usage

This project was developed with Codex as a coding collaborator, contributing to implementation, refactoring, testing, and documentation. A human maintainer directed the work, made design decisions, and reviewed the output. The project's direction and responsibility for released changes remain with its human maintainer.

## License

Joy Ride is released under the [MIT License](LICENSE.md). Bundled third-party code and audio keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
