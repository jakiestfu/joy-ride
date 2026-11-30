# Frame and effects pipeline

## File layout

`renderer.ts` coordinates effects and frame composition. `render-surface.ts` owns the output canvas; `effect-reset.ts` and `performance.ts` support the pipeline. Other files are grouped by the system that owns them:

- `scene/`: page layers, camera, viewport, projection, and surface utilities.
- `vehicle/`: vehicle sprites, shadows, lighting, contact, and diagnostics.
- `marks/`: skid paths, tire marks, paint, and smoke.
- `fluid/`: liquids, smoke, ghost fields, and their presentation.
- `fire/`: combustion masks and tire fire.
- `weapons/`: weapon visuals, electricity, and sparks.
- `debris/`: debris artwork and drawing.
- `gpu/`: shared WebGL resource and state helpers.
- `webgl-fluid/`: the fluid solver, shaders, and GPU timer.

Keep new helpers with their owning system.

`GameLoop` is the only frame scheduler. It advances `GameWorld.step` in fixed
1/120-second increments, then calls `GameWorld.present` once per animation frame.
React owns setup and controls, not simulation state or drawing.

## Fixed step

1. Step controls and each vehicle's physics.
2. Scan/advance page objects once; resolve each vehicle's page contacts and
   vehicle pairs. Contact events are delivered before effects advance.
3. `Renderer.advanceEffects` advances shared weapons and effects once. It collects each
   vehicle's tires and weapons, resolves liquid contact, updates tire paint and
   sparks, then advances fire and smoke at their configured solver rates.
4. `MaterialInteractions.stepFire` snapshots active fire contacts and exposes each
   registered heat domain. Page artwork, painted DOM surfaces, canvas objects, and
   liquid pools keep their own ignition and burn state. Conductive domains supply
   discharge paths and optional ignition responses; the built-in liquid domain
   shares the connected wet-field region with liquid fire.

`Renderer.advanceEffects` does not draw. `GameWorld` owns step order and each vehicle owns its own
health, weapon state, and tire paint. `DomCollisions` owns page-object rules.
Immediate level resets use `GameWorld.resetEffects`; fades use
`GameWorld.fadeEffects`. Both keep the renderer and pending material heat in sync.

## Presentation

`Renderer.render` composes one Canvas2D frame in this order:

1. Camera, clear, optional grid and trail.
2. Cached skid and tire marks, followed by live marks and liquid pools.
3. Smoke and grounded tire fire, clipped by page walls.
4. Page text, then object, rocket, and exhaust fire, also clipped by walls.
5. Vehicle shadows, sprites, weapons, and diagnostics.
6. Sparks, object health bars, and drag guidance.

Smoke, fire, and sparks keep their WebGL resources. Liquid shapes use a CPU
coverage field and a cached Canvas2D surface. The main Canvas2D renderer
composes their canvases; it is the ordering boundary.
Vehicle lamps clip their ground spill against live solid walls. Small radial depth
rows apply those same shadows to smoke and fire without tracing walls per pixel.
`FluidQualityGovernor` lowers smoke, fire, and ghost quality below the configured
level while frames miss a 60 FPS budget for reasons other than main-thread work, and
restores it after sustained healthy frames. Fast GPUs never engage it; see
`docs/performance/architecture-evaluation.md`.
This is one presentation **schedule**, not one WebGL context or one fluid solve.
Smoke and fire share solver code but retain separate fields because their lifetime
and compositing rules differ. One fire field accepts point stamps for jets and
explosions, persistent path stamps for burning tire trails, and alpha masks for
burning objects. Each liquid pool owns a
Canvas2D shape surface. Sparks use a separate transparent WebGL overlay.

`RenderSurface` owns the host canvas bitmap, CSS scale, locked-camera output,
and canvas cleanup. `RenderCamera` owns projection and camera motion.
`SkidTrackSystem` owns live skid paths, their timing, cached tiles, and checkpoints;
`skid-path-painter` draws their geometry.
`CombustionEffects` owns grounded tire fire, the shared GPU fire field, masks,
stamps, solver timing, and their resource and checkpoint lifecycle.
`VolumetricEffects` owns smoke and ghost fields, queued smoke sources, solver
timing, and their GPU lifecycle. Ghost bodies feed their image silhouette and detail
into the same WebGL2 dye, advection, display shader, and quality settings as regular
smoke. `VehiclePickupLayer` replaces only an affected vehicle body with a localized WebGL2 deforming material. Full RGBA displacement replaces the original sprite, including its silhouette; a soft radial wave refracts locally from the actual silhouette contact without whole-body compression. Relative contact velocity, including angular motion, controls radial propagation, strength, and timing. Pickup particle origins sample the painted silhouette as the radial wave spreads, emitting two motes on a fixed 55 ms cadence. Small round motes drift along the pickup’s incoming path at 16–24% of the relative contact speed, with a narrow per-particle variation. They remain independent in scene coordinates after birth, producing a short wind trail behind the moving vehicle. They share the Sparks GPU batch with individual RGB colors; camera projection applies no screen-space lift. `VehiclePickupEffect` keeps up to three fixed-step pulses on each entity, including checkpoint and reset state. Sprite uploads and Gaussian glow coverage are cached by image/crop/damage revision, surfaces are capped at 400 × 400, and inactive pulses submit no GPU work.
`VehicleElectricityLayer` advances electrical
effects in the fixed step at a bounded 60 Hz cadence and draws their current
state during presentation.
`LiquidLayer` owns `GroundLiquids`, `LiquidAuthoring`, and liquid text occlusion.
It is the single coordinate and lifecycle boundary for authored and emitted
liquids. `GroundLiquids` owns patch resources and checkpoints.
`liquid-contact-sampler` turns live coverage into tire materials and pigment;
`liquid-conduction` builds wet
electrical paths; `liquid-burning-sources` samples active fire for cross-material
transfer. `LiquidAuthoring` owns initial deposits and reconciles `data-jr-liquid`
elements with the same `LiquidShapeField` used by emitted streams. `liquid-footprint`
rasterizes authored element shapes. Native element text stays sharp while the
liquid outline moves.
`TireMarkLayers` owns dry, wet, and seeded mark tile caches. `vehicle-liquid-step`
applies shared liquid contact to each car, and `vehicle-tire-emission` applies the
same smoke and paint rules to the player and other vehicles. `CarDiagnostics` owns the
debug overlay and its FPS sampling state. `Renderer` coordinates the ordered
fixed-step effects calls, frame composition, camera, and a
transactional checkpoint across the owners. A stable focus binding serves host
commands; vehicle updates and drawing receive their vehicle explicitly.

## Performance probes

The benchmark enables `window.__drivePerf` for CPU wall-time around named stages
and `window.__driveDrawCounts` for draw submissions and cache work. These are
development probes, not GPU timings. Smoke and combustion full-screen WebGL pass counts reveal shader
work. Liquid contact, deformation, and drawing use one CPU coverage field per patch.
Frame rate and interval percentiles include browser scheduling and GPU work.

For comparisons, use the same browser, viewport, quality, scene, and warm-up
interval. Inspect sustained FPS and 95th-percentile frame interval alongside
stage costs. The performance HUD's managed-memory number estimates engine-owned
payloads; it is not JavaScript heap or GPU allocation telemetry.

The paint-donut browser fixture is `packages/ui/tests/browser/fixtures/playground-performance.html`
with `?objects=25&scenario=paint-donut`. Open it on the site's Vite
server through `/@fs/<absolute-repo-path>/packages/ui/tests/browser/fixtures/playground-performance.html`.
It drives four tires around eight authored paint puddles. The result records tire
contacts, warm-up and measured frame intervals, CPU stages, and raster work; it rejects samples with
too few paint contacts or a browser scheduling pause over one second. Run it in a
foreground tab. `pnpm run check:performance` also runs the matching deterministic
CPU donut workload and enforces a 12 ms p95 budget for liquid work, plus the
pixel-equivalence check for incremental paint rendering. The browser fixture is
needed for DOM and GPU costs that the CPU gate cannot measure.

## Remaining coordination

`Renderer.advanceEffects` still adapts vehicle weapons and tire emissions to
the shared effect owners, while `Renderer.render` keeps the visible layer order
in one place. Splitting either method further would require an interface across
camera, vehicles, and several effects owners; keep that order explicit until a
smaller stable input emerges. Each owner manages the lifecycle relevant to its
resources. `Renderer` retains the transaction and rollback for a complete frame
checkpoint.
