# Contributing to Joy Ride

Bug reports, focused fixes, documentation improvements, and playable examples are
welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report suspected
vulnerabilities through the [security policy](SECURITY.md).

## Start locally

Use Node.js 24 or newer and the pnpm version pinned in `package.json`.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Open `http://127.0.0.1:5173/`. Reuse the existing Next.js server for this checkout.
The vehicle creator is part of the site at `/vehicle-creator/`. Browser checks
use their own Vite server on port 5174; test fixtures stay outside the site. See
the [site guide](apps/site/README.md) for the static export, route layouts, and
Open Graph image, and the [testing guide](tests/README.md) for fixtures.

Root `pnpm dev` builds and watches the engine, browser, and UI libraries alongside
Next.js, so changes to either application or library source refresh the site.

## Choose the right place

| Area                                              | Location           |
| ------------------------------------------------- | ------------------ |
| Simulation, rendering, audio, and game rules      | `packages/engine`  |
| Input, browser sessions, and page integration     | `packages/browser` |
| React components, controls, and API documentation | `packages/ui`      |
| Public npm package and browser/CDN assembly       | `packages/embed`   |
| Next.js demo and documentation pages              | `apps/site`        |

Follow the [package boundaries](docs/package-architecture.md). Keep React out of
the engine and browser packages. Prefer named `export const` declarations when
writing JavaScript or TypeScript; framework-required default exports can wrap a
named constant.

## Make a change

For bugs, include reproduction steps, expected and actual behavior, package
version, browser, and a small example when possible. For a larger feature or API
change, open an issue describing the use case before doing substantial work.

Keep pull requests focused. Explain the resulting behavior and how you verified
it. Add regression coverage when a bug or behavioral change needs it; include
screenshots for visible changes. Update documentation when options or public
behavior change. Disclose relevant limitations or checks you could not run.

Useful checks from the repository root:

```sh
pnpm typecheck
pnpm lint
pnpm knip
pnpm test:run
pnpm check:performance:cpu
```

`pnpm check:ci` runs those checks together with version validation. `pnpm check`
also runs browser performance gates; these need an installed Chrome and a working
graphics environment. Use [the testing guide](tests/README.md) for focused suites,
browser fixtures, screenshots, and performance requirements.

Run `pnpm build` for site changes, or `pnpm build:pages` to verify the GitHub Pages
base path and embed distribution. Run `pnpm build:package` and
`pnpm check:package` for npm distribution changes. Production JavaScript chunks
must stay within the existing 230,000-byte Brotli budget.

After adding or removing audio files, run `pnpm sync:audio`. After changing public
option definitions, run `pnpm docs:options`. Keep generated files with their source
changes. Format touched files with `pnpm exec prettier --write <files>`; optional
Git hooks can be installed with `pre-commit install`.

## Releases

Maintainers manage version bumps and publishing. See the
[publishing guide](docs/npm-publishing.md); ordinary contributions do not need a
version bump unless requested.
