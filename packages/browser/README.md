# Browser runtime

This package connects the game engine to a live document without React. `src/browser-runtime.ts` owns browser startup and teardown; `src/browser-pointer.ts` handles pointer input. `src/contracts.ts` defines the package's shared types.

`src/session/` owns the BrowserSession lifecycle and persisted preferences. Shared option types and defaults come from the game option catalog; `session-option-policy.ts` adds browser-only lifetimes and startup defaults. `src/page/` owns page objects, debris, authored playground state, and DOM event translation. `src/vehicle/` owns entry markers, arrival placement, and vehicle readouts. The package's public entry points remain `src/index.ts` and `src/browser-runtime.ts`.
