# Package architecture

The root manifest defines `@joy-ride/joy-ride`; `packages/embed/dist/` holds its publishable output. Its JavaScript API and browser script share the same simulation and controller; the script can also start a ride automatically.

## Where code belongs

| Package               | Responsibility                                                                |
| --------------------- | ----------------------------------------------------------------------------- |
| `packages/game`       | Driving physics, world state, page-object rules, rendering, and audio.        |
| `packages/browser`    | Browser sessions, input, page integration, arrivals, and resource cleanup.    |
| `packages/ui`         | Optional React components, vehicle settings, documentation, and logo artwork. |
| `packages/embed`      | Private assembly package for the public API, browser script, and bookmarklet. |
| `apps/site`           | Next.js static site: playable demo and API guide.                             |
| `apps/vehicle-editor` | Independent Vite developer app for vehicle authoring.                         |
| `tests/browser`       | Test-owned HTML fixtures and their Vite server configuration.                 |

`browser` depends on `game`; `ui` depends on both; `embed` assembles all three. Dependencies must not form cycles. Game and browser code stay independent of React.

## Library builds and resolution

The `game`, `browser`, and `ui` workspaces compile their public JavaScript
entrypoints with Vite into each package's ignored `lib/` directory. Package exports
keep application consumption separate from source development:

| Resolution           | Target                        | Used by                                                 |
| -------------------- | ----------------------------- | ------------------------------------------------------- |
| `import` / `default` | Compiled ESM in `lib/`        | Next.js and other application bundlers                  |
| `source`             | Original TypeScript in `src/` | Vite fixtures, editor, embed builds, and test harnesses |
| `types`              | TypeScript source contracts   | Type checking                                           |

The root TypeScript configuration enables the `source` condition. Vite and Vitest
configurations select it explicitly, including their server-side resolution when
applicable. Next.js uses normal package imports to consume compiled ESM; it does
not need application loaders for library-owned `?inline` CSS or `?raw` assets.
Those source imports are processed by the owning library's Vite build. Shared UI
theme and stylesheet exports still use the site's normal Tailwind/PostCSS pipeline.

Run `pnpm build:libraries` to build `game`, then `browser`, then `ui`. Declared
dependencies remain external so the application framework can select their normal
server or browser entrypoints. This also keeps one shared game/browser runtime
and lets UI use the host React and React DOM. Pure server-side logo data is
available through `@joy-ride/ui/brand/logo`; React brand components use
`@joy-ride/ui/brand`. The separately
assembled npm/CDN distributions still live in `packages/embed/dist/`.

Root `pnpm build` and `pnpm build:pages` prepare the libraries before building the
Next.js site. Root `pnpm dev` first builds the libraries and prepares static
documentation, then runs their Vite build watchers alongside the standard Next.js
development command. Library changes update the compiled ESM that Next watches;
app changes use Next's normal hot reload. The watchers preserve existing output
while rebuilding so they do not temporarily remove modules from the running app.

If running Next directly from its workspace instead of using root `pnpm dev`,
start the library watchers separately after an initial `pnpm build:libraries`:

```sh
pnpm --parallel --filter @joy-ride/game --filter @joy-ride/browser --filter @joy-ride/ui dev
```

Fresh production library builds clean their output directories.

## Application and test ownership

The site's root layout and metadata live under `apps/site/src/app/`. Homepage-only
components are colocated in `app/_components/`; documentation-only components live
in `app/docs/_components/`. Shared navigation belongs in `src/components`, hooks in
`src/hooks`, and constants in `src/lib`. Route markup uses Tailwind utilities and
shared UI controls; `app/globals.css` supplies only stylesheet imports, the local
font, and global runtime variables.

The Next.js site uses port 5173. Browser testing commands independently start or
reuse Vite on port 5174 through `scripts/browser-fixtures.ts`. The vehicle editor
uses its own app and port 5175. Test fixtures and editor routes are not served or
exported by Next.js. See the [site guide](../apps/site/README.md),
[testing guide](../tests/README.md), and [editor guide](vehicle-editor.md).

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
