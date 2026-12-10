# UI package

`src/components/` is grouped by visible feature: canvas hosts, documentation, embed settings, overlays, the vehicle dialog, preview, showcase, and shared shadcn components in `ui/`. `src/brand/` holds logo behavior; `src/documentation/` holds the canonical Markdown and document model; `src/hooks/`, `src/input/`, and `src/runtime/` hold nonvisual support code. The root `src/*.ts` files are deliberate public entry points.

React component filenames use PascalCase, hooks use `useName`, and utility and entrypoint filenames use kebab-case.

Vehicle editing lives in the site at `apps/site/src/app/vehicle-creator/`, outside the runtime UI graph. Open `/vehicle-creator/` from the main site navigation.

Settings controls and the embed editor read the shared [option catalog](../engine/src/options/catalog.ts). One Settings panel handles game behavior, visuals, and performance. Dialog appearance and access belong to the embed editor.
