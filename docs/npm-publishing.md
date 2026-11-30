# Publishing Joy Ride

The private `packages/embed` workspace builds `@joy-ride/joy-ride` into `packages/embed/dist/`. That directory is the published package: JavaScript entrypoints, types, styles, and assets sit at its root. Run the release commands below from the repository root.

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

`pnpm build:package` prepares the distribution. `pnpm check:package` packs it and verifies imports, types, and bundling from an isolated install. Use `pnpm run publish:package` to release it; do not publish the repository root directly.

## Check the published files

Confirm the new version on npm and test its browser script:

```text
https://unpkg.com/@joy-ride/joy-ride@latest/embed.js
```

`@latest` redirects to a specific version. Keep its script, stylesheet, chunks, and assets together when self-hosting. See the [installation guide](../packages/ui/src/documentation/api.md#installation) for package entrypoints.
