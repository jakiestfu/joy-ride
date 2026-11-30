# Site

The site publishes four pages:

| Page                         | Source                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `/` — playable homepage      | `src/HomeContent.tsx` and `src/HomePage.tsx`                                     |
| `/docs/` — API guide         | `src/docs/DocsPage.tsx`; content lives in `packages/ui/src/documentation/api.md` |
| `/learn/` — driving school   | `src/LearnPage.tsx` and `src/learn-lessons.ts`                                   |
| `/audio/` — sound comparison | `src/audio-main.tsx`                                                             |

Use the shared shadcn controls and theme in `packages/ui`. Theme tokens live in
`packages/ui/src/components/ui/theme.css`; site layout lives in `src/styles.css`.

`src/components/SiteTexture.tsx` and `SiteTexture.css` provide the site's grid and
asphalt backgrounds. They inherit the page theme and stay separate from the engine.

```tsx
<SiteTexture as="section" texture="grid" gridSize={28}>...</SiteTexture>
<SiteTexture texture="asphalt" tone="dark">...</SiteTexture>
```

`as`, element props, and refs work normally. Omit `tone` to inherit the theme,
or choose `light` / `dark` for a contrasting area.

Use the existing Vite server at `http://127.0.0.1:5173/`. Browser fixtures in
`packages/ui/tests/browser` use Vite's development filesystem route on that server;
they are not published with the site.

The [vehicle editor](../../docs/vehicle-editor.md) lives in `vehicle-editor/`. Run `pnpm run vehicle-editor` from the repository root to open it on the same dev server. Its entry is excluded from production builds.
