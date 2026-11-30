# Game core

## File layout

- `game-world.ts` coordinates the simulation step, while `game-loop.ts` owns fixed-step scheduling.
- `scene-geometry.ts`, `game-events.ts`, and `material-interactions.ts` define contracts and events shared by scene adapters.
- `slow-mo.ts`, `presented-frame-rate.ts`, and `host-callbacks.ts` hold small runtime policies.
- `canvas/` contains the canvas-only level schema, scene adapter, and browser host.

Source filenames and folders use kebab-case. New top-level files require an explicit update to the layout check in `tests/architecture.test.mjs`.

Game and browser code are independent of React. `BrowserSession` manages the browser clock, input, placement, and listeners. `JoyRide.tsx` supplies the React canvas and UI; `TouchControls.tsx` supplies touch input. Physics and effects stay in game code.

`GameLoop` runs fixed 1/120 second steps, at most twelve per animation frame, then
presents once. It drops excess catch-up time after a slow frame and clears pending time
while paused or hidden. This keeps controls responsive without replaying a backlog.

`GameWorld.step` owns the order within each step:

1. Read player input; parked vehicles receive neutral controls.
2. Advance every registered vehicle through the same physics.
3. Follow the active camera, advance scene objects once, resolve viewport and scene contacts
   for each registered vehicle, then resolve vehicle pairs and deliver their
   audio and visual events before effects advance.
4. Advance the vehicle's burn lifecycle, then its weapons, liquids, tire marks,
   smoke, and fire through the shared renderer and effects pipeline.
5. Deliver any new contact events produced by weapons.

`GameWorld.present` updates audio and draws once per animation frame. Readouts and
external state snapshots run outside the 120 Hz path. The event queue is synchronous
and one-step only; a contact has no subscription or browser event overhead. Events
emitted while a queue is being drained remain for the next drain.

## Vehicle ownership

`VehicleEntity` owns a stable ID, physics simulation, health and deformation,
the current control input/source, weapon phases and projectiles, and tire paint.
`GameWorld.spawnVehicle` registers a player vehicle or a parked vehicle with the same physics and state ownership. A world has at most one player vehicle. When there is no player, the first registered car is the scene focus. The world owns scene geometry, effects, audio routing, camera, and the event queue. Collision contacts receive each vehicle's damage explicitly; the renderer receives each vehicle for effects and presentation.

An XState v5 actor tracks the vehicle's discrete `drivable` and `destroyed`
lifecycle. Death cancels pending fire while existing projectiles continue, and the
fixed-step burn timer controls respawn. Health, motion, control values, and weapon animation timers stay
in the existing simulation classes. The actor receives events only when a
lifecycle boundary is crossed, not on every physics step. Every registered vehicle
has its own physics step, page-contact pass, weapon state, tire paint, liquid
contacts, and draw pass. Shared page objects, smoke and fire fields, liquid pools,
and the effects clock advance once per fixed step. The focus vehicle supplies the
camera and airflow body; all vehicles can emit into the shared effects fields.

`resolveVehicleContacts` checks each unordered pair once after page contacts. It
tests the painted collision masks after a rotated-box broad phase, separates both
cars according to inverse mass, and applies contact impulses, friction, damage,
and one shared crash event. The pair rule uses vehicle IDs and physics state,
regardless of which vehicle is player controlled.

## Scene checkpoints

`GameWorld.saveState()` returns a reusable `GameCheckpoint`. It captures each
registered vehicle's physics, weapons, damage, tire paint, controls, and persisted
XState actor snapshot, as well as
object damage and broken letters, checkboxes, odometer data, tire marks and paint,
liquid pools, sparks, weapons, and the live smoke and fire fields. GPU surfaces are
copied on the GPU when the checkpoint is requested. Restore with
`GameWorld.restoreState(checkpoint)` or `checkpoint.restore()`, then call
`checkpoint.dispose()` when finished to release those copied surfaces. The world
disposes any remaining checkpoints when it is destroyed.

The `JoyRideHandle` exposes `saveState()` and `restoreState(checkpoint)`. A checkpoint
belongs to that mounted game world and its current DOM nodes and GPU contexts. It is
an in-memory save, so it is not JSON or a cross-reload file. Audio nodes and external application state are not
checkpoint data. Engine-owned effects and page-object state resume from the saved
frame. Each subsystem captures its own mutable data; caches and browser resources
are rebuilt or copied by their owning system.

The car and combustible page objects extend `Burnable`, which owns health, burn
stages, and the one-shot explosion lifecycle. They provide their own position and
visual masks. `SceneGeometry` is the object-provider contract. `DomCollisions` owns page object selection and contact rules; `CanvasScene` supplies level data without page measurement. Keep
collision math in that system rather than adding it to a large entity base class:
one element can be crushable and combustible at the same time.

For a new object capability, add its selector and rule in `physics`, emit a typed
`GameEvent` for external effects, and let `GameWorld` consume it. For a new weapon,
add its preset and simulation in the appropriate system, then connect contact and
presentation in the existing step order. Add a focused check for the rule and run
`pnpm run check`, `pnpm run lint`, and `pnpm run build`.

## Canvas scenes

`CanvasTutorial` adds reusable step sequencing to a canvas world, including scene
setup/cleanup, action predicates, duration tracking, Skip, seeking and car-attached
instructions. The playable driving school is at `/learn/`. See
[`../tutorial/README.md`](../tutorial/README.md) for the framework-free runner and
canvas host API; run `pnpm check:tutorial` for lifecycle and real-physics checks.

`CanvasLevel` supplies versioned JSON-compatible spawn, object, and liquid definitions.
Objects use metres, Y up, and counterclockwise radians. `CanvasScene` converts to stable
scene pixels once (28 pixels/metre, Y down); camera movement never changes collision,
weapon, paint, or fire coordinates. Supported shapes are rectangles, circles and convex
polygons. The adapter owns a spatial index, health, weapon hits, destruction, cosmetic
debris, rendering, and checkpoints. Stable IDs support upsert/remove without resetting
unmodified objects. The current objects are static colliders; dynamic rigid-body props
and the level designer UI are subsequent work.

`GameWorld` takes a `SceneGeometry` as its final constructor argument, defaulting to
`EmptySceneGeometry`. The page React adapter explicitly supplies `DomCollisions`.
`CanvasWorldOptions.filterControls(controls, seconds)` lets a host apply optional
driving assistance before each physics step. It receives read-only driver input
and returns the effective controls; disabled inputs bypass it. World uses this
to add lane steering without modifying vehicle positions or velocities. The
callback does not run again during presentation.

`CanvasWorld` supplies `CanvasScene`, input listeners scoped to its canvas, a camera
without scrolling, audio, and the fixed game loop. `CanvasDrive` is the optional React
host; use `onFrame` to update your own readouts. Only the renderer
uses offscreen canvases/GPU surfaces; world objects have no DOM counterparts.

Canvas hosts can set a constant presentation scale with `viewScale` or
`setViewScale`. Geometry, tire marks, and effects retain fixed world coordinates.
Camera frames stay in physical viewport pixels.

Rectangular level objects may supply `graphic: { path, viewBox: [x, y, width, height] }`
for SVG path artwork. The canvas scene draws it without a backing collider graphic,
and burns along a 96-pixel artwork silhouette. Paths and masks are prepared lazily
in the browser, keeping level validation, construction, and collision data DOM independent.

Canvas marks and liquid fields retain a 100-metre neighbourhood to bound distant
history. Geometry comes from finite level data today; the scene-provider boundary and
stable object IDs allow later spatial streaming and editor-generated definitions.
Run `pnpm check:canvas-world` for coordinate, geometry, contact, state, and cleanup checks.

Canvas worlds support `cameraLock: true` in `CanvasWorldOptions` and
`world.setCameraLock(enabled)` at runtime. Heading lock keeps the vehicle pointing
up by rotating the whole scene; default is north-up. Locked camera heading and
position are damped with `cameraSmoothing` (default .25 seconds), adjustable with
`setCameraSmoothing(seconds)`. Zero follows immediately; angles take the shortest
arc and large teleports reset the camera. Manual scale combines with either mode,
and CanvasWorld Reset retains current camera settings.
`viewportFromDocument` / `documentFromViewport` include the rotation and HUD-safe
anchor. Rendering uses a bounded overscan square with constant dimensions while
turning, avoiding empty corners and turn-driven GPU buffer resizing.

Canvas hosts may also supply `drawForeground(ctx, scroll, viewport)` in
`CanvasWorldOptions` for roofs, canopies and other overhead scenery. It draws
after vehicles and world effects, before health/HUD overlays, using the same
world-space coordinates as `drawGround`.

### Vehicle lights

Canvas worlds accept `lighting` with `underglow` (a six-digit hex color or `undefined`),
`underglowOpacity` (0–1), `headlights`, and `taillights`. Underglow starts off;
headlights and tail lights start on. Decorative light appears only on dark
backgrounds, using the same surface detection as tire marks. Braking still produces
a softer rear red glow in daylight. Ghost and destroyed vehicles emit no light.

```ts
const world = new CanvasWorld(canvas, level, {
  lighting: { underglow: '#c93cff', underglowOpacity: 0.7 },
});
world.toggleLight('underglow');
world.setLighting({ headlights: false });
world.getLighting(); // A copy of the normalized current options.
```

U toggles underglow, L headlights, and K tail lights. React `JoyRide` accepts the
same `lighting` prop and an `onLightingChange` callback to keep controlled settings
in sync with shortcuts. Its ref exposes `setLighting`, `getLighting`, and
`toggleLight`. Browser embeds accept `mount({ lighting })`, with
`ride.setLighting(partialOptions)` and `ride.toggleLight(name)` commands. Garage →
Settings → Lights edits colour, opacity, and the three switches; exported embeds
include these settings.

The neon halo follows the cropped vehicle sprite's alpha silhouette. Brake-light
sampling is limited to red rear-corner pixels and suppresses large red body regions.
Masks and halos are cached, including failed cross-origin readbacks. The light
renderer paints faint ground spill, then the existing GPU smoke display evaluates
up to twelve light fields against actual fluid density and edges. Headlights reach
about six vehicle lengths; red and neon scattering stay close to their source.
No smoke is injected by lights, and lighting adds no simulation/render targets.
Lighting caches are excluded from checkpoints, while serializable options restore
with scene state. `pnpm check:smoke` includes the lighting checks.
