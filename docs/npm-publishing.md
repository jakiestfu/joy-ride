# Publishing Joy Ride

The private `packages/embed` workspace builds `@joy-ride/joy-ride` into `packages/embed/dist/`. That directory is the published package: JavaScript entrypoints, types, styles, and assets sit at its root. Run the release commands below from the repository root.

The npm exports resolve to `npm.js`, `npm-embed.js`, and `npm-bookmarklet.js`, with shared code in `npm-chunks/`. This build leaves React and React DOM external and declares React 19 peers. The separate `index.js`, `embed.js`, and `embed-chunks/` distribution bundles React for direct browser/CDN loading. Keep both distributions when publishing the package.

The npm build disables Vite's JavaScript module preloading. The consuming bundler owns chunk URLs and preloading; Vite's relative dependency links otherwise resolve to `file://ROOT` module URLs in Turbopack development mode. Package verification rejects those Vite preload dependency maps in npm entrypoints and chunks. The standalone CDN build keeps its browser preloading.

React externals are owned by `esmExternalRequirePlugin`, which also converts bundled CommonJS UI dependencies to ESM peer imports. A top-level `external` rule for React would bypass that conversion and leave browser-incompatible runtime `require` calls in the lazy menu. Package verification imports that menu without a global `require` to check this integration.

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
npm view @joy-ride/joy-ride version
```

Your npm account needs permission to publish to `@joy-ride`. The publishing script stops before building if the version already exists or npm cannot be reached. It then builds, verifies, and publishes with public access.

## Check the package

`pnpm build:package` prepares both distributions. `pnpm check:package` packs them and verifies imports, types, React peers, and consumer rebundling from an isolated install. It checks a 230,000-byte Brotli limit for every consumer chunk and for the complete static import closures of the startup, browser session, and renderer. This catches a static vendor split being merged back into an oversized runtime by an application bundler. Use `pnpm run publish:package` to release it; do not publish the repository root directly.

## Check the published files

Confirm the new version on npm and test its browser script:

```text
https://unpkg.com/@joy-ride/joy-ride@latest/embed.js
```

`@latest` redirects to a specific version. Keep its script, stylesheet, chunks, and assets together when self-hosting. See the [installation guide](../packages/ui/src/documentation/api.md#installation) for package entrypoints.
