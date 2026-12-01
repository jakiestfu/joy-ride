# Publishing Joy Ride

The private `packages/embed` workspace builds `@joy-ride/game` into `packages/embed/dist/`. That directory is the published package: JavaScript entrypoints, types, styles, and assets sit at its root. Run the release commands below from the repository root.

The package has three integration choices and a lightweight bookmarklet helper:

| Export or browser file                   | Output                               | React ownership              | Startup                                                                             |
| ---------------------------------------- | ------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------- |
| `@joy-ride/game` or CDN `index.js`       | `index.js`, shared `embed-chunks/`   | React and React DOM included | Explicit `mount()`                                                                  |
| CDN `embed.js` or `@joy-ride/game/embed` | `embed.js`, the same `embed-chunks/` | React and React DOM included | Installs the global and declarative script mounting                                 |
| `@joy-ride/game/react`                   | `react.js`, shared `npm-chunks/`     | Host React and React DOM     | The named `JoyRide` component owns lifecycle; imperative `mount()` is also exported |
| `@joy-ride/game/bookmarklet`             | `bookmarklet.js`                     | None                         | Pure code/URL helpers; no runtime mount                                             |

React 19 and React DOM 19 are optional peers at the package level. The root and
CDN entries work without an installed React framework. The `/react` entry
needs a compatible host runtime. Never make `/react`
import the self-contained JavaScript entry: that would bundle another React into
a React application.

Optional peers still enforce supported versions when a host already has React.
Because peers apply to the package rather than one export, npm can reject an
incompatible React installation even if the consumer intends to use only the root entry.
For those hosts, the standalone CDN files avoid npm peer resolution; the React
entry still requires React 19 and React DOM 19.

Both build variants disable Vite's application module-preload helpers. Consumer
bundlers and browsers resolve the normal ESM chunk imports and asset URLs. Broad
manual rendering groups are avoided so shared helpers cannot pull the renderer
implementation into the initial API or bookmarklet helper graph. Keep the session,
renderer, and menu behind their runtime imports.

React externals are owned by `esmExternalRequirePlugin`, which also converts
bundled CommonJS UI dependencies to ESM peer imports, including JSX runtimes and
`react-dom/client`. A top-level `external` rule alone can leave browser-incompatible
runtime `require` calls in the lazy menu. Package verification loads that menu
without a global `require`.

The package name is `@joy-ride/game` as of 0.25.0. Its internal engine is the
`@joy-ride/engine` workspace in `packages/engine`; that workspace is not the public
npm game package. Changing the package name does not publish it, configure npm
publisher access, or deprecate the former `@joy-ride/joy-ride` package automatically.

## Release through GitHub

1. Update the version in the root `package.json`.
2. Run `corepack pnpm run sync:versions` to update workspace versions.
3. Run `corepack pnpm check`.
4. Commit the changes and push to `main`.

A push that changes the root `package.json` starts **Package publishing**. You can also run that workflow manually on `main`. It builds the package, verifies an isolated install, and publishes the new version.

For first-time setup, configure npm trusted publishing for repository `jakiestfu/joy-ride`, workflow `package-publishing.yml`, with direct publishing allowed. The workflow uses GitHub's identity token; it does not need an npm token secret.

## Publish from your machine

Use a clean checkout with a new, synchronized version:

```sh
corepack pnpm install --frozen-lockfile
npm login
corepack pnpm run publish:package
npm view @joy-ride/game version
```

Your npm account needs permission to publish `@joy-ride/game`. Any trusted-publisher configuration must cover that package name. The publishing script accepts a structured registry `E404` as a first release under a new package name. Existing versions, authentication failures, unstructured responses, and unavailable registries stop publication before the build. A verified new version is built, checked, and published with public access.

## Check the package

`pnpm build:package` prepares both ownership variants and their public entrypoints. `pnpm check:package` packs them and verifies imports, types, optional React peers, a framework-free JavaScript consumer, React consumers, and consumer rebundling from an isolated install. It checks a 230,000-byte Brotli limit for every consumer chunk and for the complete static import closures of the startup, browser session, and renderer. Named helper consumers must stay below 25,000 bytes Brotli, with no reachable dynamic imports or external dependencies. This catches a static vendor split being merged back into an oversized runtime by an application bundler. Use `pnpm run publish:package` to release it; do not publish the repository root directly.

## Check the published files

Confirm the new version on npm and test its browser script:

```text
https://unpkg.com/@joy-ride/game@latest/embed.js
```

`@latest` redirects to a specific version. Keep its script, stylesheet, chunks, and assets together when self-hosting. See the [installation guide](../packages/ui/src/documentation/api.md#installation) for package entrypoints.
