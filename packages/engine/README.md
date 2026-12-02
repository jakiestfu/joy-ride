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
  packages/engine/src/assets/audio/generated/collision-soft.mp3 --duration 2 --seed 42
```

The two arguments are a quoted prompt and an output file path (`.mp3` or `.wav`).
`--duration` defaults to 3 seconds; omit `--seed` for a random take. Parent folders
are created automatically. Existing audio/provenance files are protected unless
you pass `--force`. The script submits one job, polls for completion, and saves
`<output>.json` with the prompt, model, returned seed, generation ID, and SHA-256.
Each successful generation consumes API credits; downloading and polling do not
submit another generation. Keep API keys out of source control.

For engine playback, generate MP3s using the [audio set filenames](src/assets/audio/README.md),
run `pnpm run sync:audio`, then select `audioSet: 'generated'`. Files not supplied
by your set fall back to `default/`. WAV output is useful as an editing master;
convert it to MP3 before adding it to a runtime set.

**Licensing:** a folder name does not make generated audio CC0. Keep
`cc0-preview/` for recordings with an explicit CC0 source/license record; put AI
takes in a separate set such as `generated/` and retain their provenance JSON.
Stability's [hosted-audio policy](https://kb.stability.ai/knowledge-base/stable-audio-commerical-and-usage-licensing)
permits standalone distribution, subject to its [terms](https://stability.ai/terms-of-service).
Any CC0 dedication is a separate decision covering rights you actually hold;
the generator does not assign a license automatically.
