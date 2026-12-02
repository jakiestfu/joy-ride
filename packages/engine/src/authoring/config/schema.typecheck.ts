import type { LevelObject } from '../../game/canvas/canvas-level';
import {
  definePlayground,
  type ObjectSpec,
  type ObjectPatch,
  type VehicleConfiguration,
  type VehiclePatch,
} from './schema';

const artwork: ObjectSpec = { breakable: { health: 80 }, burnable: { burnSeconds: 12 } };
const fuel: ObjectSpec = { combustible: { health: 100 }, crushable: true };
const vehicle: VehicleConfiguration = {
  vehicle: 'mazda-mx5-nd-2019',
  slots: { 1: { action: 'eject', liquid: 'mud' } },
};
const hud: ObjectSpec = { hud: { field: 'speed', unit: 'kmh' } };
// @ts-expect-error Fuel cannot also fragment.
const fuelFragments: ObjectSpec = { combustible: true, breakable: true };
const fuelArtwork: ObjectSpec = { combustible: true, burnable: {} };
// @ts-expect-error Crushing and fragmenting are different transformations.
const crushFragments: ObjectSpec = { crushable: true, breakable: {} };
// @ts-expect-error A drive-over crushable cannot be a blocking wall.
const crushWall: ObjectSpec = { crushable: true, solid: true };
// @ts-expect-error Vehicle and liquid instance families are exclusive.
const vehicleLiquid: ObjectSpec = { vehicle: 'mazda-mx5-nd-2019', liquid: 'oil' };
// @ts-expect-error Vehicle lifecycle is not ordinary breakable-artwork lifecycle.
const breakableVehicle: ObjectSpec = { vehicle: 'mazda-mx5-nd-2019', breakable: true };
const rocketLiquid: VehicleConfiguration = {
  vehicle: 'mazda-mx5-nd-2019',
  // @ts-expect-error A rocket cannot take an emitter material.
  slots: { 4: { action: 'rocket', liquid: 'oil' } },
};
// @ts-expect-error Non-speed HUD values cannot use speed units.
const fpsUnit: ObjectSpec = { hud: { field: 'fps', unit: 'kmh' } };
// @ts-expect-error Readout and artwork adapters cannot own the same child nodes.
const fragmentedHud: ObjectSpec = { hud: { field: 'speed' }, breakable: true };
// @ts-expect-error Readout and pushable adapters cannot own the same child nodes.
const pushableHud: ObjectSpec = { hud: { field: 'health' }, pushable: true };
// @ts-expect-error Paint and readout adapters cannot own the same child canvas/output.
const paintedHud: ObjectSpec = { hud: { field: 'health' }, liquid: { kind: 'paint' } };
const vehiclePatch: VehiclePatch = { slots: { 1: { amount: 2 } } };
// @ts-expect-error Selecting a new emitter action requires its material.
const incompleteAction: VehiclePatch = { slots: { 1: { action: 'eject' } } };
// @ts-expect-error Vehicles do not carry page presentation capabilities.
const vehicleTexture: VehicleConfiguration = { vehicle: 'mazda-mx5-nd-2019', surface: 'grid' };
const partialHud: ObjectPatch = { hud: { precision: 1 } };
// @ts-expect-error Decorative textures were removed.
const noTexture: ObjectPatch = { surface: false };
const frozenDefinitions = definePlayground({ liquids: { ink: { base: 'paint' } } });
// @ts-expect-error The nested readonly type reflects the frozen catalog.
frozenDefinitions.liquids!.ink.base = 'oil';
void [
  artwork,
  fuel,
  vehicle,
  hud,
  fuelFragments,
  fuelArtwork,
  crushFragments,
  crushWall,
  vehicleLiquid,
  breakableVehicle,
  rocketLiquid,
  fpsUnit,
  fragmentedHud,
  pushableHud,
  paintedHud,
  vehiclePatch,
  incompleteAction,
  vehicleTexture,
  partialHud,
  noTexture,
];

const canvasObject: LevelObject = {
  id: 'crate',
  position: { x: 0, y: 0 },
  shape: { type: 'circle', radius: 1 },
  breakable: { health: 80 },
  burnable: true,
};
const canvasFuelArtwork: LevelObject = {
  id: 'fuel',
  position: { x: 0, y: 0 },
  shape: { type: 'circle', radius: 1 },
  combustible: true,
  burnable: true,
};
const canvasImplicitHealth: LevelObject = {
  id: 'crate',
  position: { x: 0, y: 0 },
  shape: { type: 'circle', radius: 1 },
  // @ts-expect-error Health alone does not select a destruction behavior.
  health: 80,
};
const canvasSurface: LevelObject = {
  id: 'crate',
  position: { x: 0, y: 0 },
  shape: { type: 'circle', radius: 1 },
  // @ts-expect-error Canvas does not silently accept unsupported DOM surfaces.
  surface: 'grid',
};
void [canvasObject, canvasFuelArtwork, canvasImplicitHealth, canvasSurface];
