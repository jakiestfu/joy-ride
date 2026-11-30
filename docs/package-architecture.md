# Package architecture

The root manifest defines `@joy-ride/joy-ride`; `packages/embed/dist/` holds its publishable output. Its JavaScript API and browser script share the same simulation and controller; the script can also start a ride automatically.

## Where code belongs

| Package            | Responsibility                                                                |
| ------------------ | ----------------------------------------------------------------------------- |
| `packages/game`    | Driving physics, world state, page-object rules, rendering, and audio.        |
| `packages/browser` | Browser sessions, input, page integration, arrivals, and resource cleanup.    |
| `packages/ui`      | Optional React components, vehicle settings, documentation, and logo artwork. |
| `packages/embed`   | Private assembly package for the public API, browser script, and bookmarklet. |
| `apps/site`        | Playable demo, documentation site, and driving school.                        |

`browser` depends on `game`; `ui` depends on both; `embed` assembles all three. Dependencies must not form cycles. Game and browser code stay independent of React.

## Working across boundaries

- Use `@joy-ride/joy-ride` to add a playground to a page. Advanced hosts can use the [engine entrypoints](../packages/ui/src/documentation/api.md#engine-package-boundaries); implementation files and vendor modules are private.
- Keep layout and styling in the host page. `data-jr-hud` writes live values into your own HTML.
- Keep simulation state in game code. React sets up the experience and presents controls.
- Keep resource cleanup and checkpoints with the system that owns those resources. Rendering and page-contact helpers remain internal game modules because they share game-owned types.

## Shared options

[The option catalog](../packages/game/src/options/catalog.ts) defines each shared setting once: its type, default, validation, editor control, and category. Browser sessions, canvas worlds, the homepage, and embeds consume that catalog. Mount inputs and saved setups place `game` and `dialog` directly at the top level.

- **Game:** display, audio, performance, tools, and playground rules.
- **Dialog:** embed appearance, visible tabs, and settings access.

`dialog.showGameSettings: false` hides the Settings tab. Vehicle switching, reset, and driving remain available. Host callbacks and startup resources remain host options rather than portable settings.

Run `pnpm docs:options` after changing the catalog to update the [generated reference](../packages/ui/src/documentation/api.md#jr-doc-settings-access).

## Find the details

- [Rendering pipeline](../packages/game/src/rendering/README.md): frame order, effect owners, GPU resources, and performance probes.
- [Public API guide](../packages/ui/src/documentation/api.md): supported entrypoints and integration examples.
- [Testing guide](../tests/README.md): architecture, lifecycle, browser, and performance checks.

Run `pnpm check:architecture` to check package dependencies and public exports.
