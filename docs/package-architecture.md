# Package architecture

The root manifest defines `@joy-ride/game`; `packages/embed/dist/` holds its publishable output. Its CDN, JavaScript, and React integrations share the same simulation, mount options, and controller. `packages/engine` is the internal `@joy-ride/engine` workspace; it is distinct from the published game package.

## Where code belongs

| Package               | Responsibility                                                                |
| --------------------- | ----------------------------------------------------------------------------- |
| `packages/engine`     | Driving physics, world state, page-object rules, rendering, and audio.        |
| `packages/browser`    | Browser sessions, input, page integration, arrivals, and resource cleanup.    |
| `packages/ui`         | Optional React components, vehicle settings, documentation, and logo artwork. |
| `packages/embed`      | Private assembly package for the public API, browser script, and bookmarklet. |
| `apps/site`           | Next.js static site: playable demo and API guide.                             |
| `apps/vehicle-editor` | Independent Vite developer app for vehicle authoring.                         |
| `tests/browser`       | Test-owned HTML fixtures and their Vite server configuration.                 |

`browser` depends on `engine`; `ui` depends on both; `embed` assembles all three. Dependencies must not form cycles. Engine and browser code stay independent of React.

## Published entrypoints

- The root is the manual, self-contained API. It bundles React and React DOM.
- `/embed` and browser `embed.js` add globals and declarative script startup to the same self-contained runtime.
- `/react` exports the named `JoyRide` component, the imperative API, and the public mount/controller types. It uses host React and React DOM, renders through the host React tree, and owns cleanup.
- `/bookmarklet` is a pure, lightweight helper entry; importing it does not load the engine or React.

There are two runtime ownership builds, not separate game implementations. The
self-contained build produces `index.js` and `embed.js` with `embed-chunks/`; the
host-React build produces `react.js` with `npm-chunks/`. Both preserve
the renderer and session dynamic boundaries. Named exports allow helper-only
consumers to leave unused mounting code out. React peers are optional for the
package as a whole and are required only by the host-React entries.

## Library builds and resolution

The `engine`, `browser`, and `ui` workspaces compile their public JavaScript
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

Run `pnpm build:libraries` to build `engine`, then `browser`, then `ui`. Declared
dependencies remain external so the application framework can select their normal
server or browser entrypoints. This also keeps one shared engine/browser runtime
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
pnpm --parallel --filter @joy-ride/engine --filter @joy-ride/browser --filter @joy-ride/ui dev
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

- Use `@joy-ride/game` for self-contained JavaScript or `@joy-ride/game/react` for an application that supplies React. Inside this repository, custom hosts can use the [engine workspace entrypoints](../packages/ui/src/documentation/api.md#engine-package-boundaries); implementation files and vendor modules stay private.
- Keep layout and styling in the host page. `data-jr-hud` writes live values into your own HTML.
- Keep simulation state in engine code. React sets up the experience and presents controls.
- Keep resource cleanup and checkpoints with the system that owns those resources. Rendering and page-contact helpers remain internal engine modules because they share engine-owned types.

## Shared options

[The option catalog](../packages/engine/src/options/catalog.ts) defines each shared setting once: its type, default, validation, editor control, and category. Browser sessions, canvas worlds, the homepage, and embeds consume that catalog. Mount inputs and saved setups place `game` and `dialog` directly at the top level.

- **Game:** display, audio, performance, tools, and playground rules.
- **Dialog:** embed appearance, visible tabs, and settings access.

`dialog.showGameSettings: false` hides the Settings tab. Vehicle switching, reset, and driving remain available. Host callbacks and startup resources remain host options rather than portable settings.

Run `pnpm docs:options` after changing the catalog to update the [generated reference](../packages/ui/src/documentation/api.md#jr-doc-settings-access).

## Find the details

- [Rendering pipeline](../packages/engine/src/rendering/README.md): frame order, effect owners, GPU resources, and performance probes.
- [Public API guide](../packages/ui/src/documentation/api.md): supported entrypoints and integration examples.
- [Testing guide](../tests/README.md): architecture, lifecycle, browser, and performance checks.

Run `pnpm check:architecture` to check package dependencies and public exports.
