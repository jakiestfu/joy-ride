# Electricity visual study

`ElectricitySimulation` and `WebGLElectricity` implement a reusable visual effect.
They do not change vehicle health, liquid conductivity, attraction, or page objects.
The production vehicle layer composes this field with the shared sparks renderer.

## One field, several forms

The conductive domain can be a disk (`point`), polygon with dry holes (`surface`),
or a corridor around a polyline (`path`). A closed corridor supports vehicle
silhouettes and rings. Vehicle fields sample the real car sprite's alpha contour.
Sources and terminals are supplied independently of the shape. `setElectrodes`
moves them without rebuilding the lattice; `setDomain` rebuilds geometry.

A bounded irregular lattice represents the conductor. A relaxed harmonic potential
advances live leader tips incrementally at a fixed 120 Hz. Old channels leave an
ionization trace that biases later growth. Branches emerge from active tips instead
of generating a complete replacement tree on a timer. Sources and terminals remain
anchored; the channel between them moves under integrated curl forcing, elastic
restoration and drag. Cached conservative edge-clearance bounds constrain this
motion without re-querying the entire shape every frame.

Current follows a driven, lossy channel model with neighbor coupling and continuous
relaxation. Connected channels remain active for roughly 0.75–1.1 seconds; only their
last 240 ms fades out. There is no whole-bolt strobe or topology crossfade. This is a
visual dielectric-breakdown/plasma approximation, not a calibrated EM simulation.

The shader uses fractional-pixel coverage for fine antialiased cores. High current
approaches white; quieter current remains blue/violet. Geometry motion comes from
the simulation, while only the diffuse corona samples slowly advected air noise.
Kind 3 supports low-density field filaments without a white core. Kind 4 renders
soft isotropic plasma wisps from a diffusing ionization field on the same graph;
active channels inject density, neighbors exchange it, and charge dissipates
continuously. At most 128 cells add this atmospheric backing. The attractor
field uses an irregular, broad conductive region with an uneven central opening,
local electrode pairs and inward/outward branches, rather than a circular path.

Live channels emit particle attachments continuously through `onEmission`; the
`onDischarge` hook now fires when a leader reaches its terminal. Source, terminal,
and branch particles use the same Sparks pool as embers. Electrical particles
have longer visible streaks and lower drag (8–16/s); fire and metal retain their
previous behavior.

```ts
import { ElectricitySimulation } from './electricity';
import { WebGLElectricity } from './webgl-electricity';
import { Sparks } from './sparks';

const field = new ElectricitySimulation(
  {
    shape: { kind: 'point', center: { x: 120, y: 100 }, radius: 90 },
    sources: [{ x: 120, y: 100 }],
    targets: [{ x: 195, y: 100 }],
  },
  { seed: 12, strikesPerSecond: 8, branching: 0.6 },
);
const electricity = new WebGLElectricity(canvas);
electricity.resize(240, 200, devicePixelRatio);
const sparks = new Sparks();
field.onDischarge = ({ source, target }) => {
  sparks.electric(target, { x: target.x - source.x, y: target.y - source.y }, 0.5);
};
// During the host's existing frame loop:
field.step(dt);
sparks.step(dt);
electricity.render(field, timeSeconds, { dark: true, exposure: 1 });
// Compose the shared sparks using its ordinary draw call.
// For an isolated event, set strikesPerSecond: 0 and call field.discharge().
// On teardown: field.dispose(); electricity.dispose(); sparks.dispose();
```

## Shared particles

`Sparks.electric(point, direction, strength)` uses the existing spark/ember pool,
GPU batch, scene collisions, checkpoints, and 360-particle cap. Electrical kind 4
has 60–220 ms life, drag, seeded lateral curl, no ember buoyancy or gravity,
and a blue-white needle with cyan/violet cooling. `setElectricalPalette` accepts
normalized `color` and `corona` RGB triples. Kinds 0–3 keep their original behavior.
Particles emit at contacts, branch tips and live channel attachments.
The shared renderer stores premultiplied color with linear coverage, preserving
soft particle tails in both DOM composition and canvas video capture.

## Bounds and verification

The default field budget is 1,800 nodes (hard maximum 4,096), with at most ten
retained discharge topologies. The GPU uses one fixed 8,192-instance buffer and
one instanced draw per frame, with no readbacks. Backing resolution is bounded to
three million pixels and DPR 2. Geometry rebuilding is a setup operation; move
contacts or adjust visual controls without rebuilding it. The effect creates no
animation loop of its own; its caller owns frame scheduling.

- `pnpm exec vitest run tests/electricity.test.ts`
- `pnpm exec vitest run tests/electric-sparks.test.mjs`
- `pnpm exec vitest run tests/sparks.test.mjs`

Related background: [Physically Based Animation and Rendering of Lightning](https://gamma-web.iacs.umd.edu/LIGHTNING/lightning.pdf).
The visual approximation here uses bounded fixed-step growth and channel dynamics
for a browser effect; it is not a reproduction of that full solver.
