# Development servers

- The site is a standard Next.js application at `http://127.0.0.1:5173/`, started with `pnpm dev`. It does not serve test fixtures or the vehicle editor.
- Before starting a site server, check whether port 5173 already serves this checkout's `apps/site`. Reuse that process and hot reload when it does. If another project owns the port, resolve the conflict; never choose another site port.
- Keep the site server running across edits. Run production builds to verify output, not to refresh the dev page.
- Engine browser fixtures belong to `tests/browser/`. Test commands start or reuse a separate Vite server at `http://127.0.0.1:5174/` through `scripts/browser-fixtures.ts`; its `/__joyride_fixtures` identity must match this checkout's `tests/browser` directory.
- For interactive fixture work, run `node scripts/browser-fixtures.ts`. Test commands close fixture servers they start and leave reused servers running. Keep this test process separate from Next.js.
- The vehicle editor is a separate developer app at `http://127.0.0.1:5175/`, opened by `pnpm vehicle-editor`.
- Use the fixed port for each tool. Stop accidental extra servers after identifying them, and leave an existing site server on 5173 running.

# Project skills

- The repository's `untangle-codebase` skill is in `skills/untangle-codebase/SKILL.md`. Read it when a user asks for a whole-codebase untangling pass.
