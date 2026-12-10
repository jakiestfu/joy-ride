# Site

The site uses the Next.js App Router and publishes a static export. Shared HTML,
fonts, theme styles, and social metadata belong to `src/app/layout.tsx`; route
entries live in `src/app/`. Interactive playground components remain client-side.

The site publishes two pages:

| Page                    | Source                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `/` — playable homepage | `src/app/page.tsx` and its private `_components/` directory                                                         |
| `/docs/` — API guide    | `src/app/docs/page.tsx` and `_components/docs-content.tsx`; content lives in `packages/ui/src/documentation/api.md` |

Use the shared shadcn controls and theme in `packages/ui`. Theme tokens live in
`packages/ui/src/components/ui/theme.css`. Route components use Tailwind utilities;
`src/app/globals.css` contains only the UI stylesheet imports, font face, and global
runtime variables. Shared navigation lives in `src/components/`; the theme hook
and site constants live in `src/hooks/` and `src/lib/`.

`SiteTexture` from `@joy-ride/ui/controls` provides reusable grid and asphalt
surfaces. It inherits the page theme and preserves the native HTML element.

```tsx
<SiteTexture as="section" texture="grid" gridSize={28}>...</SiteTexture>
<SiteTexture texture="asphalt" tone="dark">...</SiteTexture>
```

`as`, element props, and refs work normally. Omit `tone` to inherit the theme,
or choose `light` / `dark` for a contrasting area.

Run `pnpm dev` from the repository root and reuse the existing development server
at `http://127.0.0.1:5173/`. This app uses the standard Next.js development server.
Engine browser fixtures belong to `tests/browser/` and run independently on port
5174 when testing commands need them; see the [testing guide](../../tests/README.md).

The root command builds the engine, browser, and UI libraries, then watches those
libraries alongside the standard Next.js dev process. Next consumes their compiled
ESM exports; Vite-specific source asset handling stays in the library builds.
Library edits rebuild automatically, and app edits use Next's normal hot reload.
See the [package architecture](../../docs/package-architecture.md#library-builds-and-resolution)
for export conditions and running workspace commands separately.

If filesystem event watching is unavailable in a restricted environment, start
the same server with polling enabled:

```sh
JR_POLLING=1 WATCHPACK_POLLING=true CHOKIDAR_USEPOLLING=1 pnpm dev
```

Normal development uses native filesystem events; polling is an optional fallback.
`JR_POLLING=1` also enables polling for the library build watchers. Those watchers
accept `CHOKIDAR_USEPOLLING=1` or `true` as an alternative.

Run `pnpm build` for a static site build, or `pnpm build:pages` for the GitHub Pages
base path and distributable embed files. Next's `opengraph-image.tsx` metadata route
uses `ImageResponse` to render the social preview during the static build.

The [vehicle creator](../../docs/vehicle-editor.md) lives at `/vehicle-creator/`
and is included in the static export. It loads its browser-only editor on that
route, with image, JSON, and JavaScript downloads. Saved vehicles use the same
browser library as the playground. There is no separate editor server.
