# Physics and page interaction

## File layout

- `artwork/` measures, fragments, moves, and presents text and image artwork.
- `collision/` contains reusable contact geometry and area impact rules.
- `combustion/` owns burnable state, sprite masks, and fire propagation.
- `liquid/` defines liquid recipes and their physical properties.
- `paint/` owns automatic paint discovery and paint transitions.
- `vehicle/` contains vehicle masks, damage, vehicle-to-vehicle contact, and wall impact.
- `zones/` contains attractors and enter/stop zone geometry.
- `dom-collisions/` adapts those rules to live page elements. Its `scene.ts` owns the step lifecycle; `object-selection.ts` owns capability selection. The `artwork/`, `combustion/`, `contact/`, `liquid/`, and `presentation/` folders hold DOM-specific implementations.
- `dom-collisions.ts` is the single root-level re-export for the DOM scene adapter.

These are internal folders in `@joy-ride/engine`; the public API remains `@joy-ride/engine/physics`. Source filenames and folders use kebab-case, and `tests/architecture.test.mjs` checks the top-level layout.

## DOM collision ownership

The root `dom-collisions.ts` path re-exports the adapter from
`dom-collisions/scene.ts`. The scene adapter retains the
`beginStep → stepVehicle → endStep` order, live scan and measurement caches,
and checkpoint rollback. `dom-collisions/object-selection.ts` owns playground subscriptions
and cached capability selections. `dom-collisions/contact/vehicle-wall-contact.ts` resolves viewport
bounds and wall contacts while the scene adapter decides which objects are
solid for the current step. Artwork discovery, measurement, and fragmentation
live in the sibling artwork modules.

`DomArtworkFire` owns fragment exposure, ignition, burn state, and measured heat
contacts; `dom-collisions/artwork/text-fire.ts` advances fragment and graphic fire. Projectile sweeps
live in `dom-collisions/contact/projectile-hit.ts`; blast effects live in `dom-collisions/contact/area-impact.ts`;
vehicle-to-artwork contact geometry lives in `dom-collisions/artwork/vehicle-artwork-contact.ts`.
Crushable target styling and paint bursts live in `dom-collisions/contact/crush-contact.ts`.
`combustion/fire-transfer.ts` defines heat transfer between artwork, fuel objects, and liquid
fire. `MaterialInteractions` registers heat and conductive domains, and each
material retains its own propagation and burn state.
`dom-collisions/liquid/liquid.ts` reads HTML liquid recipes and authored color; `dom-collisions/liquid/liquid-backing.ts`
hides only the source fill while the ground-liquid field is active. The same
field handles paint, oil, water, mud, and custom recipes. `DomCollisions` owns
DOM measurement; `dom-collisions/liquid/liquid-step.ts` reconciles element seeds with `Renderer` and
advances tire contact against deformable paint.
`DomCollisions` keeps contact order and the scene lifecycle. Health bar
and debug canvas overlays live in `dom-collisions/presentation/collision-presentation.ts`.

The wall resolver receives measured shapes and callbacks for damage and impact
events. `DomCollisions` still chooses contact candidates and keeps damage,
fragment, and fire updates in their required step order. Moving the adapter
into another package would expose mutable game and renderer internals and
reverse the current dependency direction.
