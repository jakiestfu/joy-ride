# Game package

`@joy-ride/engine` owns the simulation and effects. The public entry points are the files in `src/public/`; callers should import those package exports instead of internal source paths.

- `src/game/`: fixed-step world coordination, scene contracts, and the canvas host in `canvas/`.
- `src/physics/`: physical and page interaction rules grouped by artwork, collision, combustion, liquid, paint, vehicle, and zones. `dom-collisions/` adapts those rules to live DOM elements.
- `src/rendering/`: frame and effect owners grouped by scene, vehicle, marks, fluid, fire, weapons, debris, GPU helpers, and the WebGL fluid solver.
- `src/audio/`, `src/vehicle/`, `src/authoring/`, `src/options/`, `src/input/`, and `src/state/`: focused runtime domains. Authoring keeps configuration, DOM bindings, and interactions in separate groups.
- `src/assets/`: shipped audio, fonts, vehicle art, and weapon art. `src/vendor/` contains third-party code.

The local READMEs in `src/game/`, `src/physics/`, and `src/rendering/` explain ownership in detail. `tests/architecture.test.mjs` checks the dependency graph and package boundaries.
