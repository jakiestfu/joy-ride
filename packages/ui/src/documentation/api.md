## Get started

Add a drivable car to your page, then choose which elements it can interact with. Start with a script or npm, and mark existing elements with `data-jr-*` attributes.

### Installation

Choose CDN, JavaScript, or React. All three accept the same authored configuration
and expose the same ride controller.

| Integration | Entry                  | React runtime                               | Startup                                             |
| ----------- | ---------------------- | ------------------------------------------- | --------------------------------------------------- |
| CDN         | `embed.js`             | Included                                    | A script with `data-jr-mount` starts automatically. |
| JavaScript  | `@joy-ride/game`       | Included                                    | Call `mount()` explicitly.                          |
| React       | `@joy-ride/game/react` | The application's React 19 and React DOM 19 | Render `JoyRide`; the component owns cleanup.       |

Choose one integration per page. The root import, `@joy-ride/game`, bundles React
and starts only when you call `mount()`. The `/embed` entry adds globals and
declarative script startup; `/react` shares the application's React runtime.
React and React DOM are optional package peers; the JavaScript and CDN entries do
not need an installed React runtime.

#### CDN

Paste this into an HTML page:

```html
<h1
  data-jr-breakable
>
  Drive through this headline
</h1>

<script
  type="module"
  src="https://unpkg.com/@joy-ride/game@latest/embed.js"
  data-jr-mount
></script>
```

`data-jr-mount` starts Joy Ride when the document is ready. Drive with **WASD** or the arrow keys; click the car to change vehicles. See [Script tag options](#jr-doc-script-tag-options) for presets, saved preferences, routing, and arrival targets.

#### npm, pnpm, or Yarn

```sh
npm install @joy-ride/game
```

Use `pnpm add` or `yarn add` instead if those manage your project. Mount after the
page elements exist. This entry includes React and React DOM internally; no
framework installation is needed.

```ts
import { mount } from '@joy-ride/game';

const ride = mount();

await ride.ready;

// Call ride.dispose() when the host view is removed.
```

The package import does not mount automatically. It is safe to import during
server rendering, but call `mount()` only in the browser after page content exists.

#### React

In an application using React 19 and React DOM 19, import the React entry so Joy
Ride shares the application's runtime. It does not include another copy of React.

```tsx
'use client';

import { JoyRide } from '@joy-ride/game/react';

export const JoyRideExperience = () => (
  <JoyRide
    initialOptions={{
      player: { vehicle: 'porsche-911-997' },
      game: { quality: 'high', masterVolume: 0 },
    }}
  />
);
```

`JoyRide` mounts after the component reaches the browser and disposes the ride on
unmount. It renders its controls through the host React tree, supports Strict Mode,
and does not create a separate React root. The initial options accept the same
`MountOptions` or saved `PlaygroundConfiguration` as `mount()`.

| Prop             | Meaning                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| `preset`         | Named defaults, currently `"sfw"`. Applied once at mount; explicit initial options override them. |
| `initialOptions` | Initial authored configuration. Read when mounting; use a new component `key` to replace it.      |
| `settings`       | Live `RuntimeOptionsPatch` for `game` and `dialog`, applied without remounting.                   |
| `ref`            | A React ref to `RideController` or `null`; commands that need the world still await `ride.ready`. |
| `onReady`        | Receives the initialized `RideController`.                                                        |
| `onError`        | Receives an initialization, presentation, or live settings error.                                 |

The entry also exports the same imperative API and types for integrations that
need to call `mount()` in their own lifecycle. A default import remains the
imperative API; the `JoyRide` component is a named export. Use `/react` rather than
wrapping the root JavaScript API in a React component, which would load an additional bundled React.

#### Lazy loading React with a preset

The component resolves its preset after it loads, so the host only imports the
React entry inside `lazy()`:

```tsx
'use client';

import { lazy, Suspense } from 'react';

const JoyRideGame = lazy(() =>
  import('@joy-ride/game/react').then(({ JoyRide }) => ({ default: JoyRide })),
);

export const JoyRideExperience = () => (
  <Suspense fallback={null}>
    <JoyRideGame
      preset="sfw"
      initialOptions={{ player: { vehicle: 'porsche-911-997' } }}
    />
  </Suspense>
);
```

`preset` and `initialOptions` are read once when mounting. The preset supplies
`game` and `dialog` defaults; explicit initial options win within each group.
Saved playground configurations remain supported and their authored settings win.
Use a new component `key` to apply a different preset or initial configuration;
`settings` continues to apply live updates without remounting. Unknown preset
names report an initialization error through `onError`.

### A playground in HTML

```html
<main>
  <h1
    data-jr-breakable
    data-jr-burnable
  >
    Make a mess.
  </h1>
  <div style="background: #fafbfc">Your own layout</div>
  <div
    data-jr-liquid="paint"
    data-jr-liquid-color="#5271ff"
  >
    Blue paint
  </div>
  <button
    data-jr-trigger="click"
  >
    Drive over me
  </button>
  <output
    data-jr-hud="speed"
  >
    0
  </output> mph
</main>
```

The script from [Installation](#jr-doc-installation) starts the ride. The module import needs an explicit `JoyRide.mount()` call.

An empty capability attribute or `true` enables it; `false` disables it. Values use the units in their names, such as seconds, metres, or CSS pixels.

### A playground in JavaScript

```ts
import JoyRide from '@joy-ride/game';

const ride = JoyRide.mount({
  game: { masterVolume: 0 },
});

const titles = ride.bind('.playful-title', {
  breakable: { health: 80 },
  burnable: { burnSeconds: 12 },
});

await ride.ready;
ride.player?.update({ appearance: 'auto' });
```

Selectors, attributes, and exact-element bindings share the same schema and validation. A selector binding includes future matches. An exact-element binding overrides that element's attributes.

Joy Ride finds authored objects throughout the page. Add a behavior to any existing element; no playground wrapper is needed.

### Lifecycle and readiness

`JoyRide.mount()` returns a controller immediately. You can register bindings and listeners while it loads. Await `ride.ready` before world commands such as spawning vehicles or pouring liquid. Readiness includes loading and decoding the selected vehicle image. Image failures reject `ride.ready`; no placeholder vehicle is drawn. `ride.player` and `ride.state` are `null` until ready; tours wait automatically.

Only one ride can be mounted on a page. `JoyRide.active` returns its controller, or `undefined`. Call `ride.dispose()` before mounting another; repeated disposal is safe. Disposal restores the page and releases listeners and resources. Initialization errors reject `ride.ready` and clean up. Commands fail after disposal; `ride.player` and `ride.state` return `null`.

Sound starts muted until a browser user gesture permits it. `ride.startAudio()` explicitly requests audio startup; browser autoplay rules still apply.

### Coordinate conventions

Browser placement, vehicle snapshots, and public event positions use CSS **document pixels**, X right and Y down. `angleDeg` is clockwise. Vehicle speed is `speedMps`. A supplied element places a vehicle or pour at its centre. Vehicle state is deeply readonly.

Canvas level definitions and low-level simulation positions use **metres**, X right and Y up. Do coordinate conversion at the browser/canvas boundary.

## Page objects

Make existing page elements block the car, move, break, burn, or crush. Use HTML attributes for simple setups and `ride.bind()` for JavaScript control.

### Object capabilities

`ObjectSpec` describes an existing page element. Each capability accepts a boolean or its option object, except `solid`/`pushable` which are booleans.

| Property            | Options / meaning                                                                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | Stable scene ID; unique across registered objects. Otherwise generated.                                                                       |
| `object`            | Named object recipe from `definitions.objects`.                                                                                               |
| `enabled`           | `false` suspends the resolved object's capabilities.                                                                                          |
| `solid`             | Blocking element bounds.                                                                                                                      |
| `pushable`          | Pushable lettering; not an arbitrary DOM rigid body.                                                                                          |
| `breakable`         | `true` or `{ health?: positive number }`.                                                                                                     |
| `burnable`          | `true` or `{ burnSeconds?, ignitionSeconds?, spreadSeconds? }`; durations in seconds. Burn duration is positive; ignition/spread may be zero. |
| `combustible`       | Fuel lifecycle: `true` or `{ health?, burnSeconds?, blastRadiusPx? }`. Positive values.                                                       |
| `crushable`         | `true` or `{ scale?, opacity? }`, each between 0 and 1.                                                                                       |
| `points`            | Optional nonnegative points awarded when the object is destroyed, a pickup is collected, or a parking/stop zone qualifies.                    |
| `liquid`            | Liquid recipe and options; see Liquids in HTML.                                                                                               |
| `pickupEffectColor` | Optional pickup ripple color: six-digit hex or RGB tuple.                                                                                     |
| `trigger`           | Zone preset/options; see Objectives and points.                                                                                               |
| `hud`               | One readout `{ field, unit?, precision? }`, or `false`.                                                                                       |
| `meta`              | JSON-compatible application metadata; available on object snapshots/events.                                                                   |

Breakable artwork supports text and root SVG elements. Liquid paint supports HTML and filled SVG shapes (`rect`, `circle`, `ellipse`, `path`, and polygons). Triggers, crushing, combustible fuel, and pushable text require HTML elements. Solidity and HUD readouts support more target types. Unsupported targets report a diagnostic.

### Compatibility rules

- `breakable` and `burnable` can be used independently or together.
- `combustible` excludes `breakable`; `burnable` can set its fire profile.
- `crushable` excludes `breakable` and explicit `solid: true`; crushing combustible fuel is allowed.
- HUD readouts exclude breakable/burnable/pushable artwork and paint on the same node. Artwork traversal skips HUD-owned descendant text. Use separate sibling targets for independent content.
- Vehicles have their own JS configuration and are never created through `ride.bind` or HTML.

TypeScript catches incompatible literal configurations. Runtime validation checks complete merged results, including future DOM edits and JavaScript callers.

### Composition and precedence

From lowest to highest precedence: engine defaults, named recipe, selector registrations in registration order, explicit attributes, exact-element registrations in registration order, then internal object overrides.

Nested options merge, arrays replace, and `undefined` never erases a lower value. `false` disables a capability. Changing a slot action replaces incompatible old action options.

```ts
const binding = ride.bind('.timber', {
  breakable: true,
  burnable: { burnSeconds: 10 },
});

binding.update({ burnable: { ignitionSeconds: 0.2 } });
binding.replace({ breakable: true }); // this layer stops adding burning
binding.dispose(); // reveal attributes / lower bindings
```

### Binding handles and inspection

`PlaygroundBinding` exposes `objects`, `update(patch)`, `replace(spec)`, `refresh()`, and `dispose()`.

`objects` lists matching readonly snapshots: `{ id, target, spec, revision }`. Use `update` to merge this binding’s options, `replace` to replace them, and `dispose` to remove the binding. Bindings have no separate readiness promise.

Selector bindings automatically track structural/attribute changes and input/change/focus events. Call `binding.refresh()` after programmatic state changes that do not produce those events, or for transient selectors such as `:hover`/`:active`. Exact-element/iterable bindings have an explicit fixed target set.

Invalid JS edits throw before committing the affected configuration. Invalid DOM edits retain the last valid configuration and emit `joyride:diagnostic`.

### Object HTML attributes

| Attribute                             | Meaning                                                                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `data-jr-id`                          | Stable object ID.                                                                                                      |
| `data-jr-object`                      | Named object recipe.                                                                                                   |
| `data-jr-enabled`                     | Boolean suspension.                                                                                                    |
| `data-jr-solid`                       | Block the vehicle.                                                                                                     |
| `data-jr-pushable`                    | Allow the vehicle to push the element.                                                                                 |
| `data-jr-points`                      | Optional nonnegative points for destruction, pickup collection, or a qualified parking/stop zone.                      |
| `data-jr-breakable`                   | Enable fragmentation.                                                                                                  |
| `data-jr-breakable-health`            | Fragmentation toughness.                                                                                               |
| `data-jr-burnable`                    | Independent artwork burning.                                                                                           |
| `data-jr-burnable-burn-seconds`       | Burning duration.                                                                                                      |
| `data-jr-burnable-ignition-seconds`   | Flame exposure before ignition.                                                                                        |
| `data-jr-burnable-spread-seconds`     | Artwork fire-spread duration.                                                                                          |
| `data-jr-combustible`                 | Enable the fuel lifecycle.                                                                                             |
| `data-jr-combustible-health`          | Fuel health.                                                                                                           |
| `data-jr-combustible-burn-seconds`    | Fuel burn duration.                                                                                                    |
| `data-jr-combustible-blast-radius-px` | Explosion radius in CSS pixels.                                                                                        |
| `data-jr-crushable`                   | Enable crushing.                                                                                                       |
| `data-jr-crushable-scale`             | Scale after crushing.                                                                                                  |
| `data-jr-crushable-opacity`           | Opacity after crushing.                                                                                                |
| `data-jr-meta-*`                      | String metadata; kebab names become camelCase metadata keys.                                                           |
| `data-jr-ui`                          | Mark host controls as UI so driving input does not steal their interactions. Explicit HUD readouts can live inside UI. |

Use `data-jr-foreground` on host UI that should stay above the vehicle and effects overlay. `data-jr-camera="fixed"` or `data-jr-camera="follow"` changes camera behavior while the car overlaps that region; `data-jr-camera-zoom` sets its zoom. `data-jr-auto-paint="false"` excludes an element subtree from automatic paint. These page attributes are separate from the object capability attributes above.

### Crush appearance and paint

Add `data-jr-crushable` to an HTML element. It crushes when the visible vehicle covers at least half its area, including CSS rotation and scale. Use `data-jr-crushable-crushed-class` to style the result; otherwise it squashes and fades. Add `data-jr-crushable-crushed-paint-color` for a paint spill sized to the element. Colors accept six-digit hex or JavaScript RGB tuples.

```html
<div
  data-jr-crushable
  data-jr-crushable-crushed-class="is-crushed"
  data-jr-crushable-crushed-paint-color="#8caa27"
>
  Your element
</div>
```

The JavaScript equivalent is `ride.bind(element, { crushable: { crushedClass: 'is-crushed', crushedPaintColor: '#8caa27' } })`. Both options are optional. Reset restores the original appearance and removes engine-added classes. The ant artwork on the homepage is an example, not a built-in object type.

### Debris

Scatter paper and leaves that react to passing cars. Paper lifts and folds; leaves skid and spin. Set a seed for a repeatable starting arrangement.

```html
<div
  data-jr-debris
  data-jr-debris-anchor="bottom"
  data-jr-debris-amount="35"
  data-jr-debris-kinds="paper leaf"
  data-jr-debris-seed="42"
>
  Your ordinary element
</div>
```

```js
await ride.ready;
const litter = ride.debris('.track', {
  anchor: 'center',
  amount: 40,
  // Omit kinds to include both materials.
  kinds: ['paper', 'leaf'],
  spread: 120,
  seed: 42,
  wind: { x: 7, y: -2 },
});
litter.gust({ x: 300, y: -65 });
litter.reset();
// litter.dispose();
```

`ride.debris(target, options?)` accepts a selector, Element, or iterable of elements. Each match gets its own collection. Selectors include future matches; removing an element removes its debris. You can also use `ride.bind('.track', { debris: { amount: 35, anchor: 'bottom' } })` or HTML attributes. HTML attributes take effect once a ride is mounted.

| Option   | HTML attribute          | Meaning                                                                                                                                             |
| -------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `amount` | `data-jr-debris-amount` | Integer 0–600 per source, default 30; scene cap 3,000.                                                                                              |
| `kinds`  | `data-jr-debris-kinds`  | `paper` or `leaf`; space/comma separated in HTML. Omit for both.                                                                                    |
| `anchor` | `data-jr-debris-anchor` | `center`, `top`, `top-right`, `right`, `bottom-right`, `bottom`, `bottom-left`, `left`, `top-left`, or `fill` across the element. Default `center`. |
| `spread` | `data-jr-debris-spread` | Scatter radius in scene pixels, default based on element size. `fill` uses the full bounds.                                                         |
| `seed`   | `data-jr-debris-seed`   | Repeatable initial arrangement, default 31.                                                                                                         |
| `color`  | `data-jr-debris-color`  | Optional 3/6-digit hex tint for paper or leaves.                                                                                                    |
| `wind.x` | `data-jr-debris-wind-x` | Horizontal ambient wind in scene pixels/second; default `7`.                                                                                        |
| `wind.y` | `data-jr-debris-wind-y` | Vertical ambient wind in scene pixels/second; default `-2`. Set both axes in HTML.                                                                  |

`reset()` restores the starting arrangement, `gust({x,y})` adds wind, and `dispose()` removes the collection. Scene reset restores authored debris; checkpoints preserve its motion. Resting pieces outside the viewport sleep to save work.

Debris is explicit. Background styling never scatters physical debris. Add `data-jr-debris`, a `debris` definition, or call `ride.debris()` wherever you want a source.

For custom canvas hosts, import `Debris` from `@joy-ride/engine/debris`. Use `scatter({x,y,width,height}, options)` and `step(seconds, vehicles, viewport, walls)` with scene-pixel geometry. The normal game loop already updates `world.renderer.debris`. Custom renderers can call `drawDebris(context, particles, viewport, dark, layer)`: draw `ground` before vehicles and `air` after.

## Vehicles and tools

Choose a vehicle, assign its tools, or define your own preset.

### Create and configure a vehicle

```ts
const kit = JoyRide.define({
  liquids: { ink: { base: 'paint', color: '#5271ff' } },
  vehicles: {
    artist: {
      base: 'mazda-mx5-nd-2019',
      slots: { 1: { action: 'eject', liquid: 'ink' } },
    },
  },
});

const ride = JoyRide.mount({ definitions: kit, player: { vehicle: 'artist' } });
await ride.ready;
const parkedCar = ride.spawnVehicle({
  vehicle: 'artist',
  at: { xPx: 300, yPx: 500 },
  angleDeg: 90,
});
```

`VehicleSpawnOptions` extends `VehicleConfiguration` with `at?: PageTarget` and `angleDeg?: number`. `PageTarget` is an Element, CSS selector, or `{ xPx, yPx }` point in document CSS pixels. The same target shape is used by `ride.pour` and `ride.enterAt`. `vehicle` is a built-in or named recipe. `id?` supplies a unique ID. Spawned vehicles are parked; the mounted player remains the only drivable car. Initial `mount.player` only accepts `vehicle`, `appearance`, and `slots`.

Built-in vehicles are grouped as **Classics** (`porsche-911-997`, `toyota-supra-a80-1993`, `mazda-rx7-fd-1999`), **Sports cars** (`ford-mustang-gt-2024`, `bmw-m4-2024`, `subaru-wrx-2024`, `audi-rs3-2024`, `toyota-gr-corolla-2026`, `mazda-mx5-nd-2019`, `nissan-gtr-r35-2007`), **Trucks & off-road** (`jeep-wrangler-2026`, `ram-2500-cummins-2026`), and **Supercars** (`lamborghini-huracan-evo-2023`, `mclaren-720s-2017`, `chevrolet-corvette-c8-z06-2023`, `ferrari-812-superfast-2017`). Use `JoyRide.listVehicleOptions()` to discover picker IDs, labels, and categories. The Vehicle tab's grid button groups the selection by category; `dialog.showVehicleNames` controls labels in both views. Custom presets may set `category`; when omitted, they appear under Sports cars.

### Vehicle handles and snapshots

| Member                       | Meaning                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `handle.id`                  | Stable vehicle identity.                                                                                                                  |
| `handle.state`               | Deeply readonly `{ id, vehicle, position, speedMps, health, maxHealth, appearance, slots }`. Materials use authored names.                |
| `handle.update(patch)`       | Validate the whole candidate before changing it. Recipe switches rebase appearance/slots; option-only patches retain the current vehicle. |
| `handle.pickupEffect(input)` | Play a contact-centered optical pickup pulse; see Pickup refraction.                                                                      |
| `handle.useSlot(number)`     | Pulse an assigned slot; returns whether input was accepted.                                                                               |
| `handle.startSlot(number)`   | Hold an assigned slot; returns whether input was accepted.                                                                                |
| `handle.stopSlot(number)`    | Release it.                                                                                                                               |
| `handle.dispose()`           | Remove the vehicle and release held actions; idempotent.                                                                                  |

`VehiclePatch` can edit existing slot options without repeating their action. Supplying a new action requires its complete configuration. Updating a live ID to a different ID is rejected. Handles continue to identify the same vehicle across same-world checkpoint restoration.

### Appearance and automatic contrast

`appearance` is `'auto'`, `'light'`, or `'dark'`. Auto samples the actual ground beneath each car, including translucent layers; explicit values override it. This is independent of the page/UI theme, background styling, and individual light switches. An explicitly disabled headlight stays disabled.

Holding Shift starts one boost burst, capped at the boost recording's duration (currently 2 seconds). Release and press again for another burst. Ending a burst by braking or releasing the throttle also requires a fresh press. Custom `driveBoost.durationSeconds` values may shorten the burst; longer values cannot extend it past the recording.

### Slot assignments

Slots are numbered 1–9. The default assignments are **Oil slick**, **Machine guns**, **Flamethrower**, **Roof rockets**, and **Ghost mode** in slots 1–5. Slots 6–9 are unassigned. `false` disables an assignment. Available assignments keep their authored order, but their keyboard and `useSlot` numbers close gaps when a slot or tool is disabled. A key already held when assignments change must be released before it can activate its new tool. `handle.state.slots` retains the authored assignments.

```ts
ride.player?.update({
  slots: { 1: { action: 'eject', liquid: 'mud', activation: 'hold', rate: 6, amount: 0.65 } },
});
ride.player?.update({ slots: { 1: { rate: 3 } } });
ride.player?.useSlot(1);
```

| Field        | Values                                                                         |
| ------------ | ------------------------------------------------------------------------------ |
| `action`     | `'eject'`, `'machineGun'`, `'flamethrower'`, `'rocket'`, `'ghost'`, `'boost'`. |
| `activation` | `'tap'` or `'hold'`; default hold.                                             |
| `liquid`     | Required for eject; forbidden for other actions.                               |
| `rate`       | Eject dose per second while held; positive; default 6.                         |
| `amount`     | Eject pulse dose; positive; default 0.65.                                      |

Liquid doses are engine units, not litres. The `toolsEnabled` switch and ghost rules apply to player and JS-created vehicles. Tool use and liquid emission are unlimited. Direct `ride.pour` places liquid in the scene. There are no HTML vehicle/weapon-slot attributes.

### Vehicle definition fields

A `VehicleDefinition` is a deep partial of `VehiclePreset` without its engine ID, plus required `base`, optional `appearance`, and `slots`. Inherit a built-in and override only what you need. Use the [vehicle creator](https://jakiestfu.github.io/joy-ride/vehicle-creator/) to upload an image, tune physics, and place wheels, lights, and exhaust. Export editable JSON, download the image asset, or copy JavaScript that mounts your vehicle. The creator is a site page; the runtime dialog keeps everyday vehicle selection and settings.

| Group                | Fields                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity             | `name`, `description`, `make`, `model`, `year`.                                                                                                                                                                                                                  |
| Mass and health      | `massKg`, `health`, `frontWeightFraction`.                                                                                                                                                                                                                       |
| Geometry             | `lengthM`, `widthM`, `wheelbaseM`, `frontAxleXM`, `rearAxleXM`, `trackWidthM`, `frontTrackWidthM`, `rearTrackWidthM`, `tireLengthM`, `tireWidthM`.                                                                                                               |
| Driving              | `engineForceN`, `reversePowerRatio`, `maxReverseSpeedMps`, `rollingResistance`, `coastDecelerationMps2`, `handbrakeDecelerationMps2`, `serviceBrakeDecelerationMps2`, `lateralResistance`, `corneringAccelerationMps2`, `maxSteerAngleRad`, `handbrakeStrength`. |
| `drift`              | `entrySpeedMps`, `slipAngleRad`.                                                                                                                                                                                                                                 |
| `launch`             | `minRpm`, `boostMps`, `boostedBoostMps`, `assistDurationSeconds`, `burnoutRampSeconds`, `chargedSpinSeconds`, `fireLifetimeSeconds`.                                                                                                                             |
| `driveBoost`         | `gainMps`, `durationSeconds`.                                                                                                                                                                                                                                    |
| `exhaust` / `lights` | Exhaust `layout`, optional individual `outlets: [{xM,yM}, ...]`, and mirrored `headlights`/`taillights` positions `{xM,yM}`.                                                                                                                                     |
| `roofRocket`         | `xM`, `yM`, `sizeM`, `panelColor`.                                                                                                                                                                                                                               |
| `machineGuns`        | `xM`, `revealM`, `roundsPerSecond`, `bulletSpeedMps`, `bulletLifetimeSeconds`.                                                                                                                                                                                   |
| `flamethrower`       | `rangeM`, `ignitionSeconds`, `spreadSeconds`, `spreadRadiusPx`, `burnSeconds`, `smokePerSecond`, `jetWidthM`, `flowRate`.                                                                                                                                        |
| `rockets`            | `roundsPerSecond`, `launchSpeedMps`, `accelerationMps2`, `maxSpeedMps`, `lifetimeSeconds`, `smokePerSecond`.                                                                                                                                                     |
| `sound`              | `engineId`, `vehicleId`, `engineLabel`, `turbo`, `horn`, and electric pedestrian/motor fade ranges.                                                                                                                                                              |
| `image`              | `src`, normalized `crop`, `bodyWidthRatio`, optional uniform `scale`, and `wheelVisualScale`. Nose points right.                                                                                                                                                 |

`sound.horn` has `lowHz`, `highHz`, `tone` (`disc`, `trumpet`, `electronic`), and `level`. Electric sound fade fields are `fadeStartMps`, `fadeEndMps`, `motorFadeStartMps`, and `motorFadeEndMps`.

Image `crop` has normalized `x`, `y`, `width`, and `height`. `bodyWidthRatio` is the painted body span as a fraction of that crop's height, excluding mirrors. Body width comes from `geometry.widthM`; length follows the cropped artwork's aspect ratio with one uniform scale. Authored `geometry.lengthM` should match that painted length. `vehicleSpriteMetrics`, `vehicleFromSpriteAlpha`, and `vehicleImageFootprint` from `@joy-ride/engine/vehicles` share this analysis and transform across imports, rendering, collision masks, and previews. `wheelVisualScale` optionally adjusts tire `length` and `width` without changing their contact positions.

Mounts use body-local metres: positive X points toward the nose and positive Y toward the driver's side. Lamps use mirrored `{xM,yM}` positions. Exhaust `outlets` are independent points used by pipe mouths and effects, so a side exit or asymmetric pair need not mirror; `[]` disables the outlets. Without explicit points, `layout` selects `left`, `right`, `center`, or `left-right`. In the vehicle creator's **Place vehicle points**, choose **Exhaust outlets**, select an outlet, and click its position. Outlets can be added or removed; changing the layout resets custom positions.

## Fire and liquids

Set artwork alight, leave a liquid trail, or let the tires pick up and mix paint.

### Fire and explosions

Hold **3** to ignite burnable artwork or liquid. Fire spreads to nearby burnable surfaces. Add `combustible` when an element should also have health and explode:

```html
<h2
  data-jr-burnable
  data-jr-burnable-burn-seconds="12"
>
  Light this up
</h2>
<div
  data-jr-combustible
>
  Fuel
</div>
```

Use `burnable` for text, SVG artwork, or colored HTML surfaces. Use `combustible` for an HTML fuel object. See [Object capabilities](#jr-doc-object-capabilities) for durations, health, and compatibility rules.

### Liquids in HTML

```html
<div
  data-jr-liquid="paint"
  style="background: #5271ff"
>
  Take some blue
</div>
<div
  data-jr-liquid="oil"
></div>
<svg viewBox="0 0 100 100" width="100" height="100">
  <circle
    data-jr-liquid="paint"
    cx="50"
    cy="50"
    r="42"
    fill="#e03139"
  />
</svg>
```

```ts
ride.bind('.paint-pad', { liquid: { kind: 'paint', color: '#5271ff', distanceM: 30 } });
```

| JS option     | HTML attribute               | Meaning                                                                       |
| ------------- | ---------------------------- | ----------------------------------------------------------------------------- |
| `kind`        | `data-jr-liquid`             | Any built-in or defined liquid recipe, such as `oil`, `water`, or `paint`.    |
| `color`       | `data-jr-liquid-color`       | Six-digit hex, JS RGB tuple, or `'auto'`; defaults to the CSS fill or recipe. |
| `distanceM`   | `data-jr-liquid-distance-m`  | Nonnegative tire carry distance.                                              |
| `opacity`     | `data-jr-liquid-opacity`     | 0…1, multiplied by the recipe's opacity.                                      |
| `deformation` | `data-jr-liquid-deformation` | 0…4.                                                                          |

Liquids inherit their recipe’s handling and fire properties. HTML liquids follow the element’s border, rounded corners, and transforms; SVG liquids follow the filled shape and supported clip paths. Tire contact can deform either without adding volume. Text and other HTML content stay above the liquid.

With `game.autoPaint: true`, eligible colored HTML backgrounds and SVG fills become paint. Named colors, HSL, OKLCH, and Display P3 are supported. Neutral colors, pale tints, and nearly black backgrounds stay unchanged. Use `data-jr-auto-paint="false"` on an element or ancestor to exclude it. Unsupported SVG masks and clips remain ordinary artwork. Paint mixes with tire pigment. Use `ride.pour` or an emitter for liquid placed independently of an element.

### Liquid definitions

Built-ins include `oil`, `water`, `mud`, `paint`, `iridescent-oil`, `clear-water`, `wet-clay`, and experimental `concept-water`, `concept-oil`, `concept-syrup`, `concept-clay`, `concept-lava`, `concept-acid`, and `concept-paint`.

| Field           | Meaning                                                                                |
| --------------- | -------------------------------------------------------------------------------------- |
| `base`          | Existing built-in or catalog liquid name.                                              |
| `color`         | Six-digit hex or RGB tuple, 0…255 channels.                                            |
| `thickness`     | Material thickness, 0…1.                                                               |
| `deformation`   | Tire-driven outline deformation, 0…4.                                                  |
| `opacity`       | Material opacity, 0…1.                                                                 |
| `burnLifetime`  | Positive seconds of fuel at an ignited location.                                       |
| `burnable`      | Boolean; inherit the base material. Oil burns; water, paint and mud do not by default. |
| `fireSpreadMps` | Positive connected-surface fire-front speed.                                           |
| `effect`        | Optional status-effect definition refreshed on wheel contact.                          |

`burnable` inherits from the base liquid. For example, `{ base: 'paint', burnable: true, burnLifetime: 8 }` makes paint flammable; `{ base: 'oil', burnable: false }` keeps oil's handling without catching fire. Flames, explosions, and connected fire spread all respect `burnable`. Newly burnable materials default to 12 seconds of fuel and 3.2 metres/second of fire spread unless overridden.

Burning text, SVG artwork, painted HTML boxes, combustible objects, and burnable liquid can ignite nearby materials. Text and SVG spread through neighboring ink, liquids spread through connected wet cells, and combustible objects follow their health and explosion lifecycle. Heat crosses between those materials at nearby burning points; the same scene-fire renderer draws their flames and smoke. A colored element with `data-jr-burnable` burns as a surface; add `data-jr-combustible` when it should also have health and an explosion.

An effect specifies `lifetime` and `modifiers`, with optional `additiveModifiers` and `intensity: 'linear' | 'pulse' | 'constant'`. Lifetime uses `{ unit: 'seconds' | 'distanceM', amount }`; modifiers are factors such as grip, speed, or drive force. Additive modifiers apply finite stat changes. `StatusEffectDefinition` is exported from `@joy-ride/engine`.

### Pouring liquid

```ts
ride.pour('ink', { at: document.querySelector('#paint-zone')!, amount: 24 });
ride.pour('water', { at: { xPx: 300, yPx: 500 }, amount: 12 });
```

`ride.pour(liquid, {at, amount?, color?})` resolves a catalog liquid, converts document placement, and deposits it. `at` accepts the same `PageTarget` as vehicle spawning and entry. Amount must be finite and positive, default 24. `color` is an optional pigment override. Slots can emit the same liquid by its authored name. No HTML liquid fixture is required.

## Objectives and points

Objectives describe what to accomplish. Zones define where pickups, parking, checkpoints, and page interactions happen. Use either on its own, or combine zones into an objective.

### Trigger presets

```html
<button
  data-jr-trigger="click"
>
  Click on arrival
</button>
<input
  type="checkbox"
  data-jr-trigger="check"
/>
<span
  data-jr-trigger="pickup"
  data-jr-trigger-event="pickup-collected"
>
  ●
</span>
<div
  data-jr-trigger="parking"
  data-jr-trigger-dwell-seconds="0.6"
>
  Park here
</div>
```

An empty trigger emits arrival events. `click` invokes native activation; `check` checks a checkbox/switch; `toggle` toggles it. `pickup` consumes once per scene. `parking` requires stopping for 0.45 seconds at at most 0.25 m/s with centre containment. Any ordinary HTML element can be the zone; the action target can be separate. Disabled targets are respected.

### Pickup refraction

Add a color to make a pickup send a brief ripple through the car. Add `points` for a score reward; either option works on its own.

```html
<span
  data-jr-trigger="pickup"
  data-jr-points="25"
  data-jr-pickup-effect-color="#349dff"
>
  ✦
</span>
```

The JavaScript binding is `{ trigger: 'pickup', points: 25, pickupEffectColor: '#349dff' }`. Colors accept any six-digit hex or a JavaScript RGB tuple. Show the shared score with a HUD readout:

```html
<output
  data-jr-hud="points"
>
  0
</output>
```

Rewards follow pickup repeat/consumption rules; reset restores pickups and clears points.

The ripple begins where the pickup touches the vehicle’s painted body. Its direction and speed account for driving, drifting, rotation, and moving pickups. It fades in 0.28–0.38 seconds and leaves a short trail of small colored particles. This is a visual effect; handling, health, and weapons stay unchanged.

You can also trigger it directly:

```ts
ride.player?.pickupEffect({
  color: '#349dff',
  origin: { x: 0.45, y: 0.1 },
  angle: Math.PI,
  velocity: 22,
});
```

| Input      | Meaning                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`    | Six-digit hex or RGB tuple.                                                                                                                                         |
| `origin`   | Optional contact in body coordinates: each axis spans −0.5 to 0.5; +X is the nose and +Y is left. Omit to derive entry from the path.                               |
| `angle`    | Pickup travel direction through the body in radians: 0 toward the nose, π/2 left, π rearward. A stationary pickup moves rearward relative to a car driving forward. |
| `velocity` | Relative contact speed in metres per second.                                                                                                                        |

Each pickup gets a slightly different distortion pattern. Up to three colors can overlap. Reset and vehicle replacement clear the effect; checkpoints restore it and its particles. The effect requires WebGL2; the normal car still draws without it. Custom images need same-origin or CORS-enabled access.

### Trigger options and attributes

The JS shape is `{ trigger: true | false | preset | options }`.

| JS option      | HTML attribute                   | Values / default                                                    |
| -------------- | -------------------------------- | ------------------------------------------------------------------- |
| `preset`       | `data-jr-trigger-preset`         | `click`, `check`, `toggle`, `pickup`, or `parking`.                 |
| `when`         | `data-jr-trigger-when`           | `'enter'` (default) or `'stop'`.                                    |
| `dwellSeconds` | `data-jr-trigger-dwell-seconds`  | Nonnegative stopped dwell.                                          |
| `maxSpeedMps`  | `data-jr-trigger-max-speed-mps`  | Nonnegative speed threshold.                                        |
| `action`       | `data-jr-trigger-action`         | `'event'` (default), `'click'`, `'check'`, `'uncheck'`, `'toggle'`. |
| `event`        | `data-jr-trigger-event`          | Additional application event name.                                  |
| `repeat`       | `data-jr-trigger-repeat`         | `'visit'` (default), `'vehicle'`, `'scene'`.                        |
| `vehicles`     | `data-jr-trigger-vehicles`       | `'player'` (default) or `'all'`.                                    |
| `target`       | `data-jr-trigger-target`         | Selector resolving exactly one action target in the document.       |
| `consume`      | `data-jr-trigger-consume`        | Boolean; hide after qualification and restore on reset.             |
| `exitMarginPx` | `data-jr-trigger-exit-margin-px` | Nonnegative rearm margin.                                           |
| `containment`  | `data-jr-trigger-containment`    | `'overlap'`, `'center'`, `'full'`.                                  |
| `requireExit`  | `data-jr-trigger-require-exit`   | Boolean; require departure before qualification.                    |
| `suspended`    | `data-jr-trigger-suspended`      | Boolean; suspend progression.                                       |
| `reveal`       | `data-jr-trigger-reveal`         | `'departed'`; reveal after departure.                               |

The root `data-jr-trigger` attribute accepts the same preset names.

Style a zone’s entered, waiting, and completed states with optional CSS classes. The same options work in HTML or JavaScript:

```html
<div
  data-jr-trigger="parking"
  data-jr-trigger-entered-class="is-entered"
  data-jr-trigger-dwelling-class="is-dwelling"
  data-jr-trigger-success-class="is-success"
>
  Park here
</div>
```

```ts
ride.bind('.parking-spot', {
  trigger: {
    preset: 'parking',
    enteredClass: 'is-entered',
    dwellingClass: 'is-dwelling',
    successClass: 'is-success',
  },
});
```

| JS option       | HTML attribute                   | Values / default                                                            |
| --------------- | -------------------------------- | --------------------------------------------------------------------------- |
| `enteredClass`  | `data-jr-trigger-entered-class`  | Optional class tokens while inside, before qualification.                   |
| `dwellingClass` | `data-jr-trigger-dwelling-class` | Optional class tokens while accumulating stopped dwell.                     |
| `successClass`  | `data-jr-trigger-success-class`  | Optional class tokens after an accepted action or completed objective step. |

`TriggerPhase` is `idle`, `entered`, `dwelling`, or `success`. Parking follows entered → dwelling → success. Moving interrupts the wait; paused time does not count toward it. Pass-through zones skip dwelling. Blocked objective steps and disabled targets cannot succeed.

Only classes for the current phase are applied. No classes are added by default; an empty string clears an option. Other classes are preserved. Reset, unbind, disable, and disposal restore the original classes. Restoring a checkpoint restores appearance without repeating actions.

Success stays visible after leaving. A repeat-per-visit trigger rearms on the next visit; completed steps and once-per-vehicle/scene triggers stay complete until reset. With several vehicles, success takes display priority over dwelling, then entered. Events report each vehicle’s own phase.

Read-only presentation markers `data-jr-trigger-state` (`idle`, `entered`, `dwelling`, `success`) and `data-jr-trigger-departed` expose interaction state for host styling. They are engine outputs, not configuration layers. `joyride:trigger:change` includes `state.phase`; `trigger:enter` reports entered and `trigger:qualify` reports success.

### Parking and stop points

Add `points` / `data-jr-points` to award points after parking or a `when: 'stop'` trigger succeeds. Speed, containment, dwell, step order, and action acceptance still apply. Arriving or staying parked earns no extra points. Omit the option or use `0` for an unscored zone.

```html
<div
  data-jr-trigger="parking"
  data-jr-points="50"
>
  Park here
</div>
<div
  data-jr-trigger
  data-jr-trigger-when="stop"
  data-jr-trigger-dwell-seconds="1"
  data-jr-points="25"
>
  Stop here
</div>
```

```ts
ride.bind('.parking-spot', { trigger: 'parking', points: 50 });
ride.bind('.stop-zone', { trigger: { when: 'stop', dwellSeconds: 1 }, points: 25 });
```

The repeat rule controls rewards: `visit` allows another after leaving and returning; `vehicle` and `scene` limit them until reset. Checkpoints restore the score without repeating rewards. Entry, click, check, and toggle triggers do not award points.

### Objectives

An objective tracks a goal and reports progress until it completes. It observes gameplay; points come from pickups, destruction, or stop zones.

| Goal                | JavaScript                            | Complete when                                                          |
| ------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| Collect pickups     | `{ type: 'collect', count: 3 }`       | Three distinct pickups are collected.                                  |
| Crush targets       | `{ type: 'crush', count: 3 }`         | Three distinct objects are crushed.                                    |
| Break targets       | `{ type: 'break', count: 3 }`         | Three distinct objects break. Burning out does not count as breaking.  |
| Ignite targets      | `{ type: 'ignite', count: 3 }`        | Three distinct objects ignite.                                         |
| Reach a score       | `{ type: 'score', points: 100 }`      | The shared score reaches 100. Here `points` is the goal, not a reward. |
| Complete zone steps | `{ steps: ['checkpoint', 'garage'] }` | The named zones qualify in the chosen order.                           |

```ts
const supplies = ride.objective('supplies', { type: 'collect', count: 3 });
ride.objective('clear-the-road', { type: 'crush', count: 2 });
ride.objective('break-the-signs', {
  type: 'break',
  count: 2,
  targets: ['sign-a', 'sign-b'],
});
ride.objective('light-the-targets', { type: 'ignite', count: 3 });
ride.objective('high-score', { type: 'score', points: 100 });

ride.on('objective:progress', ({ objective }) => {
  console.log(objective.id, objective.current, objective.target);
});
ride.on('objective:complete', ({ objective }) => celebrate(objective.id));

console.log(supplies.state);
supplies.reset();
supplies.dispose();
```

`count` is a positive whole number. Each object counts once, and disabled objects are ignored. Use `targets` to limit a goal to stable object IDs; omit it to accept any matching object. The count cannot exceed the number of listed targets.

`progress` defaults to `scene`, sharing progress across vehicles. Use `progress: 'vehicle'` for separate pickup/target counters or zone steps per vehicle; events without a vehicle do not advance vehicle-specific counters. Score goals always use the shared scene score. Optional `event` names an additional completion event.

`ObjectiveHandle` provides `id`, readonly `state` rows `{ vehicleId, current, target, complete }`, `reset()`, and `dispose()`. Shared progress uses `vehicleId: 'scene'`. Completion lasts until reset. `ride.reset()` resets every objective; checkpoints restore progress without repeating events. `dispose()` removes the objective.

### Objectives in HTML

```html
<section
  data-jr-objective="supplies"
  data-jr-objective-type="collect"
  data-jr-objective-count="3"
>
  Collect three pickups
</section>
<section
  data-jr-objective="high-score"
  data-jr-objective-type="score"
  data-jr-objective-points="100"
>
  Reach 100 points
</section>
```

The element supplies the objective's name and goal. Style it yourself; use `objective:progress` to update your progress display. Definitions and portable configuration also accept an `objectives` map containing the same specs.

| Attribute                    | Meaning                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `data-jr-objective`          | Unique objective ID.                                                               |
| `data-jr-objective-type`     | `collect`, `crush`, `break`, `ignite`, or `score`. Omit for a group of zone steps. |
| `data-jr-objective-count`    | Number of distinct pickups or targets required.                                    |
| `data-jr-objective-points`   | Shared score required by a score goal.                                             |
| `data-jr-objective-targets`  | Optional space-separated object IDs for a pickup/target goal.                      |
| `data-jr-objective-order`    | `ordered` (default) or `any`, for zone steps.                                      |
| `data-jr-objective-progress` | `scene` (default) or `vehicle`; score goals use `scene`.                           |
| `data-jr-objective-event`    | Optional additional completion event name.                                         |

### Zone steps

Group checkpoints, parking spots, pickups, or page interactions when they form one objective:

```html
<section
  data-jr-objective="delivery"
  data-jr-objective-order="ordered"
>
  <div
    data-jr-id="collect"
    data-jr-trigger="parking"
  >
    Collect
  </div>
  <div
    data-jr-id="deliver"
    data-jr-trigger="parking"
  >
    Deliver
  </div>
</section>
```

Without an objective type, descendant triggers become the steps, excluding nested objectives. Ordered steps qualify in sequence; `any` allows any order and requires every distinct step. A standalone zone works without an objective wrapper.

```ts
const delivery = ride.objective('delivery', {
  order: 'ordered',
  steps: ['collect', { target: 'deliver', when: 'stop', dwellSeconds: 0.6 }],
});
```

Each step is an object ID or `{ target, when?, dwellSeconds?, maxSpeedMps? }`. Conditions default to the zone's own configuration. Missing or disabled steps pause progress. Active objectives retain their step membership until reset or reconfiguration. Paused/hidden time does not contribute stopped dwell.

### Zone sequences

Use an objective with `steps` to group zone visits into a goal. For a standalone named sequence, `ride.route(id, spec)` accepts `RouteSpec` and returns a `PlaygroundRouteHandle`. Sequences can also be defined with `definitions.routes`, mount `routes`, or `data-jr-route` with `data-jr-route-order`, `data-jr-route-progress`, and `data-jr-route-event`. They emit `route:progress`, `route:complete`, and the corresponding objective events.

## Settings

Pass `game` and `dialog` directly to `JoyRide.mount()`: `game` controls the toy, including visuals, sound, and performance; `dialog` controls its interface.

### Updating options

```ts
ride.updateSettings({
  game: { masterVolume: 0.5, quality: 'medium', headlights: true, viewportWalls: false },
});
console.log(ride.settings.game.masterVolume);
```

Use the same two sections directly under `mount({ game: { ... }, dialog: { ... } })`: `game` for behavior, visuals, and performance, and `dialog` for the embedded UI. Updates merge by group and validate before commit. Definitions, initial bindings, and player creation do not belong in mutable runtime settings.

### Quality and appearance

Quality defaults to `high`. Changing `game.quality` updates smoke, ghost vapor, fire, and liquids, including active effects.

`game.surfaceTone` controls tire-mark contrast; each vehicle's `appearance` controls its body contrast. Both can adapt automatically to the page beneath the car. Smoke uses its natural color, and ghost mode uses the phantom appearance.

### Tools

`game.toolsEnabled` enables or disables vehicle tools. Boost stays available, including in the `sfw` preset. Tool use is unlimited. Tool IDs are `eject`, `machineGun`, `flamethrower`, `rocket`, `ghost`, and `boost`. See [Slot assignments](#jr-doc-slot-assignments) to assign them to a vehicle.

### Accent and dialog font

Set the dialog accent and font independently of the vehicle glow:

```ts
JoyRide.mount({
  dialog: { accentColor: '#e8c344', dialogFontFamily: 'inherit' },
  game: { underglow: '#66e6ff' },
});
```

`dialogFontFamily: 'inherit'` uses the page body's computed font. You can also supply a CSS `font-family` value such as `'"My Font", sans-serif'`, or set it without JavaScript:

```css
:root {
  --jr-dialog-font-family: 'My Font', sans-serif;
}
```

The font must already be loaded on the page. An explicit `dialogFontFamily` overrides the CSS variable. Script attributes override mount JSON. `accentColor` styles the dialog. Set `game.underglow` independently for the vehicle glow.

### Settings access

The vehicle dialog has one Settings tab for visuals, sound, performance, and rules. To hide it:

```ts
JoyRide.mount({
  dialog: { showGameSettings: false },
});
```

Vehicle switching, reset, driving, and enabled tools remain available. Host code can still update game settings with `ride.updateSettings()`.

The embed editor has a separate **Dialog** section for branding, theme, visible tabs, and settings access. The following reference is generated from the shared option catalog.

<!-- options:start -->

### All options

Every shared setting is shown below with its default. Omit settings you do not need. Click a property name to jump to its reference. `undefined` leaves optional styling unset; `hint: false` keeps the hint off.

```js
JoyRide.mount({
  // Game settings.
  game: {
    // Set the master audio volume.
    masterVolume: 1,

    // Play engine audio while the vehicle is idle.
    idleSound: true,

    // Choose the rendering quality for smoke, fire, and liquids.
    quality: "high",

    // Show smoke from the tires.
    tireSmoke: true,

    // Draw shadows beneath vehicles.
    vehicleShadows: true,

    // Show sparks when vehicles collide.
    sparks: true,

    // Visual body deformation from collisions.
    deform: true,

    // Shake the view during impacts and tool effects.
    screenShake: true,

    // Adapt tire marks to light or dark page backgrounds.
    surfaceTone: "auto",

    // Show renderer diagnostics.
    debug: false,

    // Show vehicle health bars.
    showHealthBars: true,

    // Point toward vehicles outside the view.
    showVehicleMarkers: true,

    // Set a six-digit hex glow color, or leave unset to disable it.
    underglow: undefined,

    // Set the strength of the underglow.
    underglowOpacity: 0.6,

    // Enable the front lights.
    headlights: true,

    // Enable the rear lights.
    taillights: true,

    // Brighten the rear lights while braking.
    brakeLights: true,

    // Allow vehicles to take damage.
    vehicleDestructible: true,

    // Enable or disable vehicle tools. Boost stays available.
    toolsEnabled: true,

    // Keep vehicles inside the visible screen.
    viewportWalls: true,

    // Turn small colored page elements into paint.
    autoPaint: false,

    // Show quick controls when hovering over the vehicle.
    showToolbar: true,

    // Drive only while focused; Escape and C remain available outside the vehicle. Use true without a hint, or a hint object for guidance.
    requireFocus: false,

    // Focus the driving area once on mount without scrolling. Later updates do not reclaim focus.
    autoFocus: false,

    // Show a hint after arrival, or false to keep it hidden.
    hint: false,

  },

  // Dialog settings.
  dialog: {
    // Show the driving controls on touch devices.
    showTouchControls: true,

    // Match the page theme or choose light or dark.
    dialogTheme: "auto",

    // Show the settings tab. Vehicle switching, driving, and reset stay available when off.
    showGameSettings: true,

    // Choose which tabs appear in the vehicle dialog.
    vehicleTabs: ["vehicle","objects","weapons","controls","settings","embed","documentation"],

    // Show the Joy Ride logo in the dialog.
    showLogo: true,

    // Show the GitHub link in the dialog.
    showGithub: true,

    // Set the dialog accent using six-digit hex.
    accentColor: undefined,

    // Set a CSS font family; inherit uses the page font.
    dialogFontFamily: undefined,

    // Show vehicle names in the dialog.
    showVehicleNames: true,

  },

});
```

### Game settings

| Option                                                                | Default  | Meaning                                                                                                                              |
| --------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [`game.masterVolume`](#jr-doc-option-game-mastervolume)               | `1`      | Set the master audio volume. 0–1.                                                                                                    |
| [`game.idleSound`](#jr-doc-option-game-idlesound)                     | `true`   | Play engine audio while the vehicle is idle.                                                                                         |
| [`game.quality`](#jr-doc-option-game-quality)                         | `"high"` | Choose the rendering quality for smoke, fire, and liquids. `high`, `medium`, `low`.                                                  |
| [`game.tireSmoke`](#jr-doc-option-game-tiresmoke)                     | `true`   | Show smoke from the tires.                                                                                                           |
| [`game.vehicleShadows`](#jr-doc-option-game-vehicleshadows)           | `true`   | Draw shadows beneath vehicles.                                                                                                       |
| [`game.sparks`](#jr-doc-option-game-sparks)                           | `true`   | Show sparks when vehicles collide.                                                                                                   |
| [`game.deform`](#jr-doc-option-game-deform)                           | `true`   | Visual body deformation from collisions.                                                                                             |
| [`game.screenShake`](#jr-doc-option-game-screenshake)                 | `true`   | Shake the view during impacts and tool effects.                                                                                      |
| [`game.surfaceTone`](#jr-doc-option-game-surfacetone)                 | `"auto"` | Adapt tire marks to light or dark page backgrounds. `auto`, `light`, `dark`.                                                         |
| [`game.debug`](#jr-doc-option-game-debug)                             | `false`  | Show renderer diagnostics.                                                                                                           |
| [`game.showHealthBars`](#jr-doc-option-game-showhealthbars)           | `true`   | Show vehicle health bars.                                                                                                            |
| [`game.showVehicleMarkers`](#jr-doc-option-game-showvehiclemarkers)   | `true`   | Point toward vehicles outside the view.                                                                                              |
| [`game.underglow`](#jr-doc-option-game-underglow)                     | Unset    | Set a six-digit hex glow color, or leave unset to disable it.                                                                        |
| [`game.underglowOpacity`](#jr-doc-option-game-underglowopacity)       | `0.6`    | Set the strength of the underglow. 0–1.                                                                                              |
| [`game.headlights`](#jr-doc-option-game-headlights)                   | `true`   | Enable the front lights.                                                                                                             |
| [`game.taillights`](#jr-doc-option-game-taillights)                   | `true`   | Enable the rear lights.                                                                                                              |
| [`game.brakeLights`](#jr-doc-option-game-brakelights)                 | `true`   | Brighten the rear lights while braking.                                                                                              |
| [`game.vehicleDestructible`](#jr-doc-option-game-vehicledestructible) | `true`   | Allow vehicles to take damage.                                                                                                       |
| [`game.toolsEnabled`](#jr-doc-option-game-toolsenabled)               | `true`   | Enable or disable vehicle tools. Boost stays available.                                                                              |
| [`game.viewportWalls`](#jr-doc-option-game-viewportwalls)             | `true`   | Keep vehicles inside the visible screen.                                                                                             |
| [`game.autoPaint`](#jr-doc-option-game-autopaint)                     | `false`  | Turn small colored page elements into paint.                                                                                         |
| [`game.showToolbar`](#jr-doc-option-game-showtoolbar)                 | `true`   | Show quick controls when hovering over the vehicle.                                                                                  |
| [`game.requireFocus`](#jr-doc-option-game-requirefocus)               | `false`  | Drive only while focused; Escape and C remain available outside the vehicle. Use true without a hint, or a hint object for guidance. |
| [`game.autoFocus`](#jr-doc-option-game-autofocus)                     | `false`  | Focus the driving area once on mount without scrolling. Later updates do not reclaim focus.                                          |
| [`game.hint`](#jr-doc-option-game-hint)                               | `false`  | Show a hint after arrival, or false to keep it hidden.                                                                               |

### Dialog settings

| Option                                                                | Default  | Meaning                                                                               |
| --------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| [`dialog.showTouchControls`](#jr-doc-option-dialog-showtouchcontrols) | `true`   | Show the driving controls on touch devices.                                           |
| [`dialog.dialogTheme`](#jr-doc-option-dialog-dialogtheme)             | `"auto"` | Match the page theme or choose light or dark. `auto`, `light`, `dark`.                |
| [`dialog.showGameSettings`](#jr-doc-option-dialog-showgamesettings)   | `true`   | Show the settings tab. Vehicle switching, driving, and reset stay available when off. |
| [`dialog.vehicleTabs`](#jr-doc-option-dialog-vehicletabs)             | All tabs | Choose which tabs appear in the vehicle dialog.                                       |
| [`dialog.showLogo`](#jr-doc-option-dialog-showlogo)                   | `true`   | Show the Joy Ride logo in the dialog.                                                 |
| [`dialog.showGithub`](#jr-doc-option-dialog-showgithub)               | `true`   | Show the GitHub link in the dialog.                                                   |
| [`dialog.accentColor`](#jr-doc-option-dialog-accentcolor)             | Unset    | Set the dialog accent using six-digit hex.                                            |
| [`dialog.dialogFontFamily`](#jr-doc-option-dialog-dialogfontfamily)   | Unset    | Set a CSS font family; inherit uses the page font.                                    |
| [`dialog.showVehicleNames`](#jr-doc-option-dialog-showvehiclenames)   | `true`   | Show vehicle names in the dialog.                                                     |

<!-- options:end -->

### Safe-for-work preset and dialog tabs

```ts
const ride = JoyRide.mount(
  JoyRide.getMountPreset('sfw', {
    game: { autoPaint: true },
    player: { vehicle: 'mazda-mx5-nd-2019' },
  }),
);
```

The preset keeps Vehicle and Controls visible, hides Settings, branding, and vehicle names, and disables vehicle destruction, tools, deformation, and sparks. Driving and slow motion remain available. It returns mount options; your `game` and `dialog` values override its defaults.

Use `dialog.vehicleTabs` to choose dialog tabs: `vehicle`, `objects`, `weapons`, `controls`, `settings`, `embed`, and `documentation`. The Tools tab uses `weapons`; Install uses `embed`; Settings uses `settings`. Install opens JavaScript first, followed by HTML, React, and Bookmarklet. `dialog.showGameSettings: false` hides Settings even when it is listed.

## Accessibility

Use `game.requireFocus` to keep driving shortcuts within the Joy Ride experience. Click the vehicle or Tab to its driving area. The toolbar, touch controls, and dialog share focus, so adjusting volume or opening help keeps it active. Buttons retain Space/Enter activation; dialog controls and text fields keep their own keys.

Tab or Shift+Tab back to the page, or click outside the experience, to release driving controls, tools, boost, and camera follow. The vehicle can coast to a stop. Refocusing resumes control.

**Escape** (quit) and **C** (clear/reset) also work outside the vehicle, including while paused. Modified keys, editable fields, Joy Ride dialogs, and events already handled by the page keep their native behavior. Account for the page-wide C shortcut when evaluating character-key accessibility requirements.

```ts
JoyRide.mount({
  game: {
    // Only capture driving keys while the vehicle is focused. No hint is shown.
    requireFocus: true,
    // Optional: focus once on mount, without scrolling. Default: false.
    autoFocus: false,
  },
});
```

`requireFocus` defaults to `false`, which keeps the original page-wide shortcuts. Pass a hint object instead of `true` to show guidance while unfocused:

```ts
JoyRide.mount({
  game: {
    // This hint returns whenever focus leaves the driving area.
    requireFocus: {
      text: 'Click or Tab to the vehicle to drive',
      placement: 'bottom',
      showAfter: 0,
    },
    // Optional ordinary hint, shown while focused.
    hint: { text: 'Drive with WASD' },
  },
});
```

Focus controls keyboard ownership; it is not an activation step. The scene and page objects initialize normally, and the entrance can run while unfocused. Moving focus does not rebuild the scene or restore converted page elements. Focusing alone never starts audio: sound still needs a browser-permitted gesture and respects the visitor's volume preference. A driving gesture can start it.

For a game-focused page, combine `requireFocus: true` with `autoFocus: true` for immediate keyboard play. Autofocus runs once; updates never take focus back. Leave it off on content pages, where moving initial focus can interrupt reading or screen-reader navigation. `autoFocus` alone does not restrict shortcuts; use both options for the Tab-out behavior. The React component accepts `requireFocus` and `autoFocus` as initial props, or through `initialOptions.game`.

### Embedding responsibly

Focus handling is one part of accessibility, not a guarantee of WCAG conformance. Keep essential navigation, forms, and information outside destructible elements. Provide a way to stop or remove the toy, explain its controls, and test the finished page with keyboard navigation and screen readers. Joy Ride respects reduced motion for its entrance; check other ongoing motion against your page's needs.

The [WCAG character-key shortcut guidance](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts) allows shortcuts scoped to a focused component. Also consider [keyboard escape](https://www.w3.org/WAI/WCAG21/Understanding/no-keyboard-trap), [predictable focus](https://www.w3.org/WAI/WCAG21/Understanding/on-focus.html), and [pausing ongoing motion](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide).

## Everything else

The smaller details: keyboard controls, lights, sound, slow motion, and the hint beside the vehicle.

### Keyboard controls

Number keys 1–9 activate assigned tools. The default tool shortcuts are:

| Key   | Tool         | While held                    |
| ----- | ------------ | ----------------------------- |
| **1** | Oil slick    | Pour oil behind the vehicle.  |
| **2** | Machine guns | Fire at breakable objects.    |
| **3** | Flamethrower | Ignite burnable objects.      |
| **4** | Roof rockets | Launch rockets repeatedly.    |
| **5** | Ghost mode   | Pass through solid obstacles. |

Oil slick uses `action: 'eject'` with `liquid: 'oil'`. Assign another liquid to pour that recipe instead. See [Slot assignments](#jr-doc-slot-assignments) for configuration. **Shift** activates Boost independently of numbered tools; each press starts one short burst.

`JoyRide.keyboardControls` supplies key labels and physical key codes. `JoyRide.availableVehicleTools()` supplies tool names and their current number keys for host-owned controls help.

### Lights and sound

Use `game.headlights`, `game.taillights`, and `game.brakeLights` to control the lamps. Set `game.underglow` to a six-digit hex color, or leave it `undefined` to disable the glow; `game.underglowOpacity` sets its strength from 0 to 1.

Press **H** to honk. `game.masterVolume` sets the volume from 0 to 1; `game.idleSound` controls engine sound while parked. Browsers require a user gesture before audio can start. See [Settings](#jr-doc-settings) for all defaults.

### Slow motion

Hold **V** for slow motion and release to return to normal speed. Defaults are half speed, a 300 ms transition, and no extra zoom. Sounds slow down with the action; input remains responsive.

From the browser controller:

```ts
await ride.setSlowMo(true, {
  speedFactor: 0.5,
  rampMs: 300,
  zoomFactor: 1.1,
  curve: 'ease-in-out',
});
await ride.setSlowMo(false);
```

React refs, browser session handles, and `CanvasWorld` also expose `setSlowMo(active, options)`. Custom engine hosts can use `world.slowMo.start()` / `stop()` and advance time through `world.advanceTime()`.

`speedFactor` is greater than 0 and at most 1; `rampMs` is nonnegative; `zoomFactor` is 0–4, with 0 disabling extra zoom. Curves are `linear`, `ease-in`, `ease-out`, and `ease-in-out`. Options persist. Changes begin a new transition from the current speed and zoom. Pausing freezes it; losing focus releases the keyboard action.

### Vehicle hint

The vehicle hint is off by default. To show one after arrival, configure it under `game`:

```ts
JoyRide.mount({
  game: {
    hint: {
      // Text shown beside the vehicle.
      text: 'Drive with WASD',
      // Wait this many milliseconds after arrival.
      showAfter: 1500,
      // Place the hint above, below, left, or right.
      placement: 'top',
      // Hide the hint on click or when the vehicle moves.
      dismiss: 'click',
    },
  },
});
```

`placement` accepts `top`, `bottom`, `left`, or `right`. `dismiss` accepts `move` or `click` (the car click). `showAfter` is milliseconds after arrival; the default is `1000` when a hint is enabled. The hint is DOM text with no pointer events, so it scrolls with the page and does not block controls.

## JavaScript API

Mount a ride, bind page elements, and control it from your application. Use `await ride.ready` before sending world commands.

The root and `/react` entries expose the same named imperative functions and
types. `mount`, `define`, `getMountPreset`, `listVehiclePresets`, `listVehicleOptions`,
`getVehiclePreset`, `availableVehicleTools`, `keyboardControls`, `overlayLayers`,
and `overlayZIndex` can be imported directly. `vehicleTools` and the
`publicDataAttributes`, `publicDataAttributeNames`, and `publicDataAttributePrefixes`
catalogs are also named exports. `getActive()` returns the same value as the
default API's `JoyRide.active` getter. Prefer named utility imports when the
mounting runtime is not needed; they let the consuming bundler omit unused code.

The examples below use the default `JoyRide` API object where several operations
are needed. Named functions and the default object share one runtime within the
chosen integration.

### Mount options

`JoyRide.mount(options?: MountOptions | PlaygroundConfiguration): RideController` starts the browser host. It also accepts a parsed, versioned configuration returned by `ride.exportConfiguration()`.

| Option        | Meaning                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `audioSet`    | Audio sample folder; missing effects fall back to the default set.                                                                  |
| `persist`     | `{ vehicle?: boolean, audio?: boolean }`; both default to `true`. Saved preferences take precedence over configured initial values. |
| `definitions` | Optional catalog of `objects`, `liquids`, `vehicles`, and `objectives`.                                                             |
| `player`      | Initial `{ vehicle, appearance?, slots? }`. Player identity is managed by the runtime.                                              |
| `bindings`    | Initial array of `{ target: selector, spec: ObjectPatch }`.                                                                         |
| `objectives`  | Objective ID → `ObjectiveSpec` map, in addition to definitions or HTML objectives. IDs must be unique.                              |
| `routes`      | Optional named sequences of zone stops. Prefer `objectives` for gameplay goals.                                                     |
| `game`        | Toy behavior, visuals, sound, performance, lights, and hint. See [Settings](#jr-doc-settings).                                      |
| `dialog`      | Interface theme, labels, tabs, touch controls, and settings access.                                                                 |
| `entry`       | Initial player entrance with `target: PageTarget`; overrides a `data-jr-entry` marker.                                              |
| `host`        | Host presentation overrides listed below.                                                                                           |

`host.foregroundSelector` keeps matching host UI above the effects overlay. `host.screenShakeProfiles` overrides shake behavior. `host.canPlaceManually` enables placement and dragging. `host.shadowDom` defaults to `true`.

`game`, `dialog`, and an entry with a selector or `{xPx,yPx}` target are portable. `host` presentation overrides and DOM element entry targets cause a strict export error; see Saving and sharing. Unknown mount properties fail rather than being ignored.

### Script tag options

The CDN embed registers `window.JoyRide`. The `data-jr-mount` attribute mounts it automatically and accepts JSON options, for example `data-jr-mount='{"game":{"autoPaint":true}}'`. Use `data-jr-mount="false"` to load the API without mounting.

- **Preset:** `data-jr-mount-preset="sfw"` applies safe-for-work defaults. It needs `data-jr-mount`; JSON options override the preset.
- **Appearance:** `data-jr-dialog-theme="light"` or `"dark"`, `data-jr-accent-color="#e8c344"`, and `data-jr-dialog-font-family="inherit"` override the same options in JSON.
- **Saved preferences:** The selected vehicle and user-changed audio settings persist on this origin. Set `data-jr-persist-vehicle="false"` or `data-jr-persist-audio="false"` to disable either. The equivalent mount option is `persist: { vehicle: false, audio: false }`. Script attributes take precedence.
- **Client-side routing:** `data-jr-unmount="route remove"` disposes on URL changes and script removal. Use either word alone for one behavior. A newly inserted script mounts again; an empty attribute enables both behaviors.
- **Arrival target:** The first `data-jr-entry` element becomes the initial destination. Add `data-jr-entry-delay-ms="1000"` to wait before the skid. `mount({ entry: { target: '#parking' } })` takes precedence. Without a target, the car enters near the viewport center.

The entry marker also accepts `data-jr-entry-angle-rad`, `data-jr-entry-distance-px`, `data-jr-entry-fade-fraction`, `data-jr-entry-steer`, and `data-jr-entry-speed-mps`. Leave these out to use the vehicle's calculated entrance. After arriving, the untouched car follows the marker if page layout moves it; driving or clicking the car ends this attachment. A hidden or offscreen marker falls back to the center entrance; call `ride.enterAt(...)` later to enter somewhere else.

### Controller properties

| Property        | Value                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ride.ready`    | `Promise<RideController>` resolving after player configuration, initial setup, and vehicle image decoding.                                   |
| `ride.player`   | The player `VehicleHandle`, or `null` before readiness, after player removal, or after disposal.                                             |
| `ride.state`    | Readonly `{ playerId, focusVehicleId, player, points }`, or `null` before readiness/after disposal. Focus and player ownership are separate. |
| `ride.settings` | Deeply readonly grouped `RuntimeOptions` snapshot.                                                                                           |

Use `ride.getVehicle(id)` for a specific vehicle; it returns a handle or `null`. The player handle remains separate from other spawned vehicles.

### Controller methods

| Method                       | Return and behaviour                                                                                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ride.bind(target, spec)`    | A `PlaygroundBinding`; target is a selector, Element, or iterable of Elements. Page objects only.                                                                                                                                   |
| `ride.inspect(element)`      | A readonly object snapshot or `null` for an Element.                                                                                                                                                                                |
| `ride.inspectById(id)`       | A readonly object snapshot or `null` for a stable `data-jr-id`.                                                                                                                                                                     |
| `ride.on(event, listener)`   | An unsubscribe function. Events and custom typing are covered in Events and HUD.                                                                                                                                                    |
| `ride.spawnVehicle(options)` | A new `VehicleHandle`; see Vehicles and tools.                                                                                                                                                                                      |
| `ride.pour(liquid, options)` | Deposit simulated liquid; see Fire and liquids.                                                                                                                                                                                     |
| `ride.objective(id, spec)`   | An `ObjectiveHandle`; see Objectives and points.                                                                                                                                                                                    |
| `ride.updateSettings(patch)` | Validate and merge grouped runtime options. Invalid updates leave working options intact.                                                                                                                                           |
| `ride.reset()`               | Restore artwork, paint, pickups, trigger classes, native controls and vehicle health; clear effects/points and objective progress. Retains vehicle placement and authored configuration. Emits `reset` for application-owned state. |
| `ride.exportConfiguration()` | A readonly portable configuration, or a typed dependency error.                                                                                                                                                                     |
| `ride.openConfigure()`       | Open the settings dialog; returns whether an anchor was available.                                                                                                                                                                  |
| `ride.startAudio()`          | `Promise<void>` requesting audio startup.                                                                                                                                                                                           |
| `ride.getCarAnchor()`        | Painted car bounds `{ x, y, width, height }` in document pixels, or `null`.                                                                                                                                                         |
| `ride.enterAt(options)`      | `Promise<'completed' \| 'interrupted' \| 'unavailable'>`; fade in an already moving player car and handbrake near an element or document point. See the arrival example below.                                                      |
| `ride.dispose()`             | Release the mounted host; safe to call repeatedly.                                                                                                                                                                                  |

### Global helpers

The default module export and `window.JoyRide` expose the same object.

| Helper                                                   | Purpose                                                                                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `JoyRide.define(definitions)`                            | Validate and deeply freeze an optional catalog without mounting a game. References are resolved in its mounted catalog. |
| `JoyRide.active`                                         | Currently mounted controller or `undefined`.                                                                            |
| `JoyRide.listVehiclePresets()`                           | Built-in and browser-saved vehicle presets.                                                                             |
| `JoyRide.listVehicleOptions()`                           | Labels/IDs for preset pickers.                                                                                          |
| `JoyRide.getVehiclePreset(id)`                           | A vehicle catalog preset or `undefined`; includes browser overrides.                                                    |
| `JoyRide.getMountPreset(id, overrides?)`                 | Return ordinary mount options for a named preset such as `sfw`; supplied options override it.                           |
| `JoyRide.vehicleTools`                                   | Tool metadata for building controls.                                                                                    |
| `JoyRide.availableVehicleTools(slots?, toolsEnabled?)`   | Return available tools with their current consecutive keyboard shortcuts.                                               |
| `JoyRide.keyboardControls`                               | Labels, key names, and physical key codes for host-owned controls help.                                                 |
| `JoyRide.overlayLayers` / `JoyRide.overlayZIndex(layer)` | Shared overlay-layer ordering and its z-index helper.                                                                   |

### Reusable definitions

`JoyRide.define({ objects?, liquids?, vehicles?, objectives? })` returns deeply readonly definitions. Each map uses application-chosen names. Resolve names inside a mounted catalog; equal names in different mounts get independent material identities. Cycles, missing references, and incompatible capabilities fail validation.

```ts
const kit = JoyRide.define({
  objects: { wood: { breakable: { health: 80 }, burnable: { burnSeconds: 12 } } },
  liquids: { ink: { base: 'paint', color: '#5271ff', thickness: 0.8 } },
  vehicles: { artist: { base: 'mazda-mx5-nd-2019', name: 'The artist' } },
  objectives: { delivery: { steps: ['collect', 'deliver'], order: 'ordered' } },
});
```

Object recipes can reference another through `object`. Vehicle and liquid recipes require `base`. Vehicles inherit shipped physics/sound/image settings without silently applying saved browser overrides.

### Layering with host menus and dialogs

Joy Ride's overlay uses a small stack by default: world `1`, foreground content `2`, and
its own backdrop and controls `3`–`4`. Host dropdowns and dialogs with a higher
layer in the same stacking context appear above the car and painted content. Joy Ride
preserves an explicit z-index on elements selected by `foregroundSelector`.

Set `--joy-ride-z-index` on the document root to move the whole stack for a host's
layer scale. The four layers use that value and the next three integers:

```css
:root {
  --joy-ride-z-index: 20;
}
```

This CSS variable is a host layering choice, so it applies to the canvas, auxiliary
effects, and native painted content together, including when the embed UI uses a shadow
root. A z-index cannot lift a dialog out of a lower parent stacking context; use a
portal into the document root or a native modal dialog for that case. Native modal
dialogs and popovers use the browser's top layer and appear above ordinary z-index
stacks.

## Events and HUD

Connect the toy to your page with live readouts and gameplay events.

### Declarative HUD

```html
<output
  data-jr-hud="speed"
  data-jr-hud-unit="kmh"
  data-jr-hud-precision="1"
>
  0
</output>
<output
  data-jr-hud="fps"
>
  0
</output>
<output
  data-jr-hud="rpm"
>
  0
</output>
<output
  data-jr-hud="gear"
>
  N
</output>
<output
  data-jr-hud="health"
>
  0
</output>
<output
  data-jr-hud="points"
>
  0
</output>
```

Choose one metric per element and style it yourself. The JS equivalent is `{hud:{field:'speed',unit:'kmh',precision:1}}`. Fields are `speed`, `fps`, `rpm`, `gear`, `health`, and `points`. Only speed accepts units: `mph` (default), `kmh`, or `mps`. Precision is an integer 0…4, default 0. `hud:false` disables a lower layer.

The runtime writes changed values only and restores owned original children on cleanup. Keep HUD targets separate from fragmentation/paint targets. Place readouts inside `data-jr-ui` controls when appropriate.

### Events and subscriptions

```ts
const unsubscribe = ride.on('objective:complete', ({ objective, vehicle }) => {
  celebrate(objective.id, vehicle?.id);
});
ride.on('object:break', ({ object }) => console.log(object.id, object.spec.meta));
ride.on('reset', () => {
  setCollectedPickups([]);
  setButtonPresses(0);
});
unsubscribe();
```

Targets dispatch bubbling `CustomEvent`s prefixed with `joyride:`. The JS subscription omits that prefix. Subscribe on the document or use `ride.on`. Listeners run outside simulation work and are isolated from host exceptions. Unsubscribe before discarding an integration; disposal removes subscriptions.

| Event name                                                                                        | Detail                                                                                        |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `object:hit`, `object:ignite`, `object:break`, `object:burnout`, `object:explode`, `object:crush` | `{ object, vehicle?, point? }`, with points on applicable events.                             |
| `trigger:enter`, `trigger:leave`, `trigger:qualify`, `trigger:change`, `trigger:stop`             | `{object, vehicle:{id}, position, speedMps, state:{inside,departed,stopped,phase}}`.          |
| `objective:progress`, `objective:complete`                                                        | `{objective:{id,type,current,target,complete}, vehicle?}` and trigger context when available. |
| `vehicle:change`                                                                                  | `{vehicle}` containing the readonly vehicle snapshot.                                         |
| `state:change`                                                                                    | The readonly `PlaygroundState` snapshot.                                                      |
| `diagnostic`                                                                                      | `{code,message,target?}` describing rejected configuration or host errors.                    |
| `reset`                                                                                           | No detail; scene objects and interactions have been restored.                                 |
| `engagement:start`                                                                                | `null`; the visitor begins playing.                                                           |
| `engagement:stop`                                                                                 | `{durationSeconds, reason}`; a play session ends.                                             |
| `dispose`                                                                                         | No detail; lifecycle notification during cleanup.                                             |

`ride.reset()`, the dialog reset, and **C / Reset screen** restore objects, pickups, zones, objectives, and native checkbox values without repeating click handlers. A car inside a zone must leave and return to trigger it again. Configuration and vehicle placement stay unchanged.

Listen for `joyride:reset` on the document, or `ride.on('reset', …)`, to clear your own counters and controlled inputs. `session.handle.clearEffects()` only fades visual effects.

### Engagement

Use these optional subscriptions to measure play sessions:

```ts
ride.on('engagement:start', () => {
  // Record a play start with your own analytics, if wanted.
});
ride.on('engagement:stop', ({ durationSeconds, reason }) => {
  // Record the session's duration in seconds and why it ended.
});
```

A session starts with accepted driving, touch controls, vehicle dragging, horn, or a toy shortcut. An entrance, focus alone, hovering, opening settings, and programmatic scene changes do not start one. Held controls and dragging keep it active. C clears without starting or ending a session.

With `requireFocus`, leaving the vehicle starts a 30-second grace period. Playing again during that period continues the same session. Otherwise it ends with reason `blur`. Without a focus requirement, 30 seconds without input ends it with reason `idle`. An inactive focused vehicle also times out. Switching tabs or windows releases controls and uses the same grace period.

Escape ends an active session immediately with reason `exit`. Quitting through the toolbar or calling `ride.dispose()` ends it with reason `dispose`. Ending an inactive session emits nothing; playing after a timeout starts a new one. Events observe input; they never pause or remove the toy themselves.

`durationSeconds` is elapsed time from first input through the last input, blur, or explicit exit. It includes short pauses within a session and excludes the final 30-second wait. It can be fractional or zero for a single brief action. It measures interaction, not attention. Timers may be delayed in background tabs; the duration still excludes that delay. Page closure cannot guarantee delivery, so hosts needing unload delivery should handle that separately.

Listen through `ride.on` or the bubbling `joyride:engagement:start` and `joyride:engagement:stop` document events. Engagement listeners run synchronously so the final event is delivered during disposal; listener errors are isolated. No identifier, storage, network request, or analytics service is added. Hosts choose whether to subscribe and what to collect under their own consent policy.

### Custom event typing

```ts
declare module '@joy-ride/game' {
  interface PlaygroundEventMap {
    'pickup-collected': { object: { id: string } };
  }
}
ride.on('pickup-collected', ({ object }) => collect(object.id));
```

Configure `trigger.event` or an objective’s `event` with an application event name. Trigger events carry trigger details; objective completion events carry objective progress. Host code can also dispatch its own bubbling `CustomEvent('joyride:pickup-collected', {detail, bubbles:true})`. Augment `PlaygroundEventMap` to type its payload accurately.

## Saving and sharing

### Portable configuration

```ts
const configuration = ride.exportConfiguration();
const json = JSON.stringify(configuration, null, 2);
ride.dispose();

const restored = JoyRide.mount(JSON.parse(json));
await restored.ready;
```

The `joy-ride-playground` format (version 3) stores definitions, player configuration, selector bindings, objectives, initial entry, and settings. It keeps authored names rather than internal IDs. HTML and application state stay with your page. This saves setup, not a running-world checkpoint.

Exact-element bindings, internal object overrides, and unsupported host-only options cannot be exported. They cause `NonSerializableDependencyError` with code `JR_NON_SERIALIZABLE_DEPENDENCY`; `dependencies` lists each `{ path, reason }`.

### Browser module without npm

Load the browser module when your application needs it, then mount manually:

```ts
const { default: JoyRide } = await import('https://unpkg.com/@joy-ride/game@latest/index.js');
const ride = JoyRide.mount();
await ride.ready;
// Call ride.dispose() when the host view is removed.
```

Use this in a browser module; install the npm package for a bundled application. This does not create a `window.JoyRide` global. The separate `/embed.js` script does. The CDN loads adjacent styles and assets; replace `@latest` with a version to pin a build.

### Embed and bookmarklet helpers

```ts
import {
  fullEmbedCode,
  asyncEmbedCode,
  npmEmbedCode,
  reactEmbedCode,
  bookmarkletUrl,
} from '@joy-ride/game/bookmarklet';

const configuration = ride.exportConfiguration();
const html = fullEmbedCode(configuration);
const asyncCdn = asyncEmbedCode(configuration);
const npm = npmEmbedCode(configuration);
const react = reactEmbedCode(configuration);
const bookmark = bookmarkletUrl(configuration);
```

All helpers use the same portable configuration. The HTML helper returns an auto-mounting module script. The CDN helper loads the runtime on demand without a package dependency; the NPM helper imports the package root, and the React helper renders the component from `/react`. The bookmarklet toggles a mounted runtime. Importing helpers does not mount the toy.

The lower-level `@joy-ride/engine/playground` entry exports `createPlaygroundConfiguration`, `parsePlaygroundConfiguration`, `NonSerializableDependencyError`, and portable configuration types. Use the factory/parser when validating stored/imported JSON.

### Validation and diagnostics

Unknown fields, invalid values, missing recipes, duplicate IDs, unsupported targets, and incompatible capabilities fail validation. `PlaygroundConfigurationError` has code `JR_INVALID_CONFIGURATION` and a property `path`. JavaScript updates throw before commit; invalid DOM edits retain the last valid spec and emit `joyride:diagnostic` with `{code,message,target?}`.

Use `ride.ready.catch(...)` for startup errors and `ride.on('diagnostic', ...)` for integration errors. Listener failures are reported while play continues; internal simulation failures stop the clock.

### Public TypeScript contracts

`@joy-ride/game` exports types for `MountOptions`, `RideController`, `PlaygroundEventMap`, `PlaygroundState`, `ObjectSpec`, `ObjectPatch`, `ObjectiveSpec`, `ObjectiveHandle`, `ObjectiveType`, `ObjectiveProgress`, `ObjectiveEventDetail`, `PickupEffectInput`, `PlayerConfiguration`, `VehicleConfiguration`, `VehiclePatch`, `VehicleHandle`, `VehicleSpawnOptions`, `RuntimeOptions`, `RuntimeOptionsPatch`, `PlaygroundConfiguration`, `Appearance`, `SlotNumber`, and `DeepReadonly`.

The game schema entry additionally provides catalog, trigger, objective, HUD, paint, and capability types plus validation/merge helpers. Prefer authored input types for configuration and readonly snapshot types for observation; runtime references and saved configuration have different ownership.

## Advanced integrations

For custom React interfaces, browser hosts, and canvas scenes inside the Joy Ride repository. Ordinary websites should use the public `@joy-ride/game` or `@joy-ride/game/react` entry. The workspace packages below are not subpaths of the published game package.

### React browser host

Use `@joy-ride/game/react` for ordinary React website setup. The following workspace packages are internal building blocks for custom hosts in this repository.

`JoyRide` from `@joy-ride/ui` connects a canvas and controls to a browser session. `onReady(world, registry)` and `JoyRideHandle.getPlayground()` expose the runtime.

React hosts using `@joy-ride/browser` can call `entryFromMarker(element)` and pass its result to `session.handle.enterAt(...)` for the same arrival behavior as a `data-jr-entry` script marker.

For an Objects tab in a custom dialog, pass `objects={joyrideRef.current?.getPlayground()?.objects}` to `VehiclePopover`. The embed handles this automatically. The inspector lets users search, preview, reveal, drive to, reset, or disable objects. Pass `onDriveToObject` to enable driving to a target. Revealing an object closes the dialog and stops camera following; resetting it leaves shared trails and particles intact.

`SceneObjectInspector` provides `getSnapshot()`, `subscribe(listener)`, `getTarget(id)`, `reveal(id)`, `reset(id)`, and `remove(id)`. The page runtime also has `resetObject(id)` and `removeObject(id)`. Removal disables the object without deleting its HTML. Scene reset restores removed objects; checkpoints preserve their state. Types `SceneObject`, `SceneObjectPreview`, and `SceneObjectInspector` come from `@joy-ride/browser`.

`VehiclePopover` supplies the dialog, `initialTab`, and host callbacks. For embeds, `dialog.vehicleTabs` chooses the visible tabs. These React building blocks configure presentation rather than portable JSON:

| Export                      | Purpose                                                                        |
| --------------------------- | ------------------------------------------------------------------------------ |
| `JoyRide`                   | React canvas/controls adapter for a browser session; forwards `JoyRideHandle`. |
| `VehicleHint`               | DOM hint anchored to the car in document coordinates.                          |
| `CanvasDrive`               | Canvas-owned level host.                                                       |
| `VehiclePopover`            | Configurable dialog, tabs, and garage callbacks.                               |
| `VehicleShowcase`           | Vehicle picker with drive-through selection and host-owned presets.            |
| `VehiclePreview`            | Inspect a preset, sprite geometry, and mounted tools.                          |
| `JoyRideLogo`               | Optional branded logo presentation.                                            |
| `joyRideLogo`               | Shared SVG artwork data for host-owned logo treatments.                        |
| `CodeBlock`                 | Escaped, copyable code examples using shadcn primitives.                       |
| `Toolbar` / `ToolbarButton` | Shared host controls.                                                          |
| `TouchControls`             | Touch input overlay producing normal vehicle controls.                         |

Shared shadcn controls are available from `@joy-ride/ui/controls`. Theme helpers are in `@joy-ride/ui/theme`, with CSS at `@joy-ride/ui/theme.css`. Engine configuration and catalogs are imported from their owning `@joy-ride/engine` entrypoints rather than re-exported from UI.

### Browser sessions without React

```ts
import { BrowserSession } from '@joy-ride/browser';

const session = new BrowserSession(canvas, {
  overlay: true,
  masterVolume: 0,
  onReady(world, registry) {
    registry.bind('.playful', { breakable: true });
  },
});
session.update({ paused: true });
session.handle.startAudio();
// Later:
session.dispose();
```

`BrowserSession(canvas, options?, presentation?)` manages the world, clock, input, and browser resources without React. `handle` provides engine commands; `touchChange(controls)` supplies host input. Use `update(patch)` for live options and `dispose()` for cleanup. Overlay sessions call `onReady(world, registry)` unless disposed first.

`BrowserSessionOptions` lists all settings, bindings, definitions, startup state, and callbacks. Fields excluded from `BrowserSessionUpdate` require a new session. Optional presentation hooks supply a toolbar, `onPresent(time, world, sound)`, and a safe camera frame. The session owns the frame clock.

`session.handle` exposes lighting (`setLighting`, `getLighting`, `toggleLight`), audio (`startAudio`), vehicle access (`getVehicle`, `getPresetId`, `setPreset`), geometry (`getCarAnchor`, `getPose`, `getPathView`), effects (`clearEffects`, `reset`, `addLiquid`, `ejectLiquid`), distance (`getDistance`, `resetDistance`, `cycleDistanceDpi`), placement (`resetTo`, `parkAt`, `enterAt`), checkpoints (`saveState`, `restoreState`), and `getPlayground` for advanced registry/world access. These engine commands use the same units and return conventions as the corresponding browser facade commands. Placement uses `{xPx,yPx,angleRad?}`; `parkAt` requires an angle. Distance readouts include their calibrated display unit. `vehicleReadout` produces shared HUD data without owning a clock.

`ride.enterAt(...)` and `session.handle.enterAt(...)` fade in a moving car and skid it to an element or document point. `delayMs` waits before arrival. The approach predicts speed from skid distance unless `initialSpeedMps` is supplied, and adds service braking when needed. `fadeFraction` controls how much of the entrance fades in. Input or disposal cancels a pending entrance. The result is `completed`, `interrupted`, or `unavailable`.

```ts
await ride.enterAt({
  target: document.querySelector('#example')!,
  delayMs: 1000,
  approach: {
    angleRad: 0,
    distancePx: 240,
    fadeFraction: 0.5,
  },
  handbrake: { steer: 0.08 },
});
```

The React `JoyRide` component creates this session and forwards `JoyRideHandle` to `session.handle`. React owns the canvas and controls; it does not own physics or browser input state.

The vehicle hover toolbar provides mute and quit controls for the player.

### Canvas-owned worlds

```ts
import { CanvasWorld } from '@joy-ride/engine';

const world = new CanvasWorld(canvas, level, { muted: true, quality: 'medium' });
world.focus();
world.setPaused(false);
// Later:
world.dispose();
```

`new CanvasWorld(canvas, level, options?)` hosts a canvas-owned scene. Levels use metres/Y-up and explicit shape geometry, with whole-object breakage. They share damage-capability constraints; unsupported DOM-only capabilities reject.

Options include `preset`, `quality`, `lighting`, `muted`, `paused`, `viewScale`, `safeArea`, `cameraLock`, `cameraSmoothing`, `pauseShortcut`, shared display and game settings, `drawGround`, `drawForeground`, `filterControls`, `onStep`, `onPauseChange`, `onHorn`, and `onPresent`.

| CanvasWorld methods                              | Purpose                                                         |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `setLevel`, `getLevel`, `reset`                  | Replace/inspect the level or restore its checkpoint.            |
| `setPaused`, `setMuted`, `focus`, `dispose`      | Host lifecycle and input focus.                                 |
| `setLighting`, `getLighting`, `toggleLight`      | Lamp configuration.                                             |
| `setViewScale`, `setSafeArea`, `getSafeViewport` | Canvas presentation and host UI insets.                         |
| `setCameraSmoothing`, `setCameraLock`            | Camera behaviour.                                               |
| `setInputEnabled`, `setAction`, `setControls`    | Host input/assist. Pass `null` controls to resume normal input. |
| `addObject`, `removeObject`                      | Runtime level objects.                                          |
| `addLiquid`, `isTouchingLiquid`, `pour`          | Canvas-world liquid authoring/contact.                          |

### Engine package boundaries

`@joy-ride/engine` keeps its default entry small: `Simulation`, `GameWorld`, `CanvasWorld`, `definePlayground`, `createPlaygroundConfiguration`, and `parsePlaygroundConfiguration`, with their core configuration types. For a site playground, use `@joy-ride/game`; the internal `@joy-ride/browser` package owns the framework-independent browser session, and `@joy-ride/ui` supplies optional React presentation.

Advanced hosts import deliberate extension entries:

| Entry                         | Responsibility                                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `@joy-ride/engine/engine`     | World/clock/checkpoint ownership, canvas levels/scenes, geometry conversions, and host event helpers.                                        |
| `@joy-ride/engine/simulation` | Simulation state, controls, vector math, and driving geometry.                                                                               |
| `@joy-ride/engine/vehicles`   | Vehicle presets/catalog, entities, slots, tools, stats, sprite geometry, and status effects.                                                 |
| `@joy-ride/engine/playground` | Authored contracts, canonical validation/composition/attribute parsing, registries, zones, HUD, runtime options, and portable configuration. |
| `@joy-ride/engine/rendering`  | Renderer host integration, lighting, overlay layers, and presentation option types.                                                          |
| `@joy-ride/engine/physics`    | DOM contacts, liquid definitions, collision-mask queries, and combustible lifecycle configuration.                                           |
| `@joy-ride/engine/audio`      | Engine audio integration.                                                                                                                    |
| `@joy-ride/engine/input`      | Keyboard controls and input bindings.                                                                                                        |

Engine objects hold live simulation state. Shaders, caches, source-file paths, and vendor modules are internal. Use portable configuration to save a playground.

`GameWorld.configureVehicle` updates a live vehicle. `saveState()` returns a same-world `GameCheckpoint` with `restore()`, `available`, and `dispose()`. Checkpoints hold engine resources and cannot be saved as JSON; dispose them when finished. `GameLoop` updates physics at 120 Hz and presents once per frame.

Use the browser API for declarative playgrounds, the React/canvas hosts for custom presentation, and the engine modules for implementing your own host. Keep host functions and DOM references outside serialized definitions.
