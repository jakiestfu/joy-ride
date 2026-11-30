# Development server

- Use only the site Vite server at `http://127.0.0.1:5173/` for browser checks. Pages such as `/effects/` and `/benchmark/` run on that same server.
- Before starting a dev server, check whether port 5173 already serves this repo. If it does, reuse that process and its hot module reload; do not start another server or choose another port.
- If port 5173 is occupied by something else, do not let Vite select another port. Resolve the conflict before starting this site's server.
- Keep the existing Vite server running across code edits and use HMR for visual checks. Run production builds only when verifying a build, not to refresh the dev page.
- If an agent started extra servers for this repo on other ports, stop those extra processes after identifying them. Leave the server on 5173 running.

# Project skills

- The repository's `untangle-codebase` skill is in `skills/untangle-codebase/SKILL.md`. Read it when a user asks for a whole-codebase untangling pass.
