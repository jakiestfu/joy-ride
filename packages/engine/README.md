# Game package

`@joy-ride/engine` owns the simulation and effects. The public entry points are the files in `src/public/`; callers should import those package exports instead of internal source paths.

- `src/game/`: fixed-step world coordination, scene contracts, and the canvas host in `canvas/`.
- `src/physics/`: physical and page interaction rules grouped by artwork, collision, combustion, liquid, paint, vehicle, and zones. `dom-collisions/` adapts those rules to live DOM elements.
- `src/rendering/`: frame and effect owners grouped by scene, vehicle, marks, fluid, fire, weapons, debris, GPU helpers, and the WebGL fluid solver.
- `src/audio/`, `src/vehicle/`, `src/authoring/`, `src/options/`, `src/input/`, and `src/state/`: focused runtime domains. Authoring keeps configuration, DOM bindings, and interactions in separate groups.
- `src/assets/`: shipped audio, fonts, vehicle art, and weapon art. `src/vendor/` contains third-party code.

The local READMEs in `src/game/`, `src/physics/`, and `src/rendering/` explain ownership in detail. `tests/architecture.test.mjs` checks the dependency graph and package boundaries.

## Generate sound effects

From the repository root, use the hosted Stable Audio API with a
[Stability API key](https://platform.stability.ai/account/keys) and API credits.
No local model, Python installation, or GPU is needed:

```sh
export STABILITY_API_KEY='your-key'
pnpm run generate:sfx "Single dry metal impact, isolated, no music or ambience" \
  /tmp/joyride-collision.mp3 --duration 2 --seed 42
```

The two arguments are a quoted prompt and an output file path (`.mp3` or `.wav`).
`--duration` defaults to 3 seconds; omit `--seed` for a random take. Parent folders
are created automatically. Existing audio/provenance files are protected unless
you pass `--force`. The script submits one job, polls for completion, and saves
`<output>.json` with the prompt, model, returned seed, generation ID, and SHA-256.
Each successful generation consumes API credits; downloading and polling do not
submit another generation. Keep API keys out of source control.

Generate new takes outside the bundled asset folder. Once approved, use the
short filenames in the [audio guide](src/assets/audio/README.md), place the
recording as an Opus source master in `src/assets/audio/default/source/`, and retain its technical generation
record in `default/processing.json`. Run `pnpm sync:audio` to prepare the runtime Opus files and refresh the registry.

All audio licenses and source credits belong in the root
[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md). A generated recording's
folder name does not assign it a license.
