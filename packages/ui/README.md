# UI package

`src/components/` is grouped by visible feature: canvas hosts, documentation, embed settings, overlays, the vehicle dialog, preview, showcase, and shared shadcn components in `ui/`. `src/brand/` holds logo behavior; `src/documentation/` holds the canonical Markdown and document model; `src/hooks/`, `src/input/`, and `src/runtime/` hold nonvisual support code. The root `src/*.ts` files are deliberate public entry points.

React component filenames use PascalCase, hooks use `useName`, and utility and entrypoint filenames use kebab-case.

Vehicle editing lives in the developer tool at `apps/site/vehicle-editor/`, outside the runtime UI graph. Run `pnpm run vehicle-editor` from the repository root.

Settings controls and the embed editor read the shared [option catalog](../game/src/options/catalog.ts). One Settings panel handles game behavior, visuals, and performance. Dialog appearance and access belong to the embed editor.
