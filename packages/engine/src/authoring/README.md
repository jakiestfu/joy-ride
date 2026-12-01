# Page authoring

`config/` owns portable definitions, object and vehicle contracts, validation, and
configuration composition. `bindings/` connects those definitions to live DOM
elements and updates host-owned text readouts. `interactions/` handles triggers,
zones, routes, pickups, and objectives. Runtime settings live in `../options/`.

The registry uses the same selector registration path for authored bindings and
internal `data-jr-*` discovery. Selector defaults are composed first, followed by
element attributes, exact element bindings, and runtime patches. Internal discovery
is not serialized with the user's bindings or saved in checkpoints.

The public `@joy-ride/engine/playground` entry remains the stable facade for these
modules. Browser session orchestration stays in `@joy-ride/browser`.
