/** Objects, zones and objectives share attributes, bindings and portable configuration. */
export { definePlayground } from '../playground/definitions';
export type {
  Appearance,
  DeepReadonly,
  JsonValue,
  Capability,
  BreakableOptions,
  BurnableOptions,
  CombustibleOptions,
  CrushableOptions,
  LiquidElementOptions,
  TriggerPreset,
  TriggerPhase,
  TriggerOptions,
  TriggerSpec,
  HudField,
  HudSpec,
  ObjectSpec,
  ObjectPatch,
  VehicleConfiguration,
  PlayerConfiguration,
  VehiclePatch,
  VehicleSlotsPatch,
  VehicleSlotPatch,
  RouteStop,
  RouteSpec,
  ObjectiveSpec,
  ObjectiveType,
  ObjectiveProgress,
  ObjectiveHandle,
  ObjectiveEventDetail,
  VehicleDefinition,
  LiquidDefinitionOptions,
  PlaygroundDefinitions,
  SlotNumber,
} from '../playground/contracts';
export { PlaygroundConfigurationError } from '../playground/validation-values';
export {
  validateObjectPatch,
  validateObjectSpec,
  validateVehiclePatch,
  validateVehicleConfiguration,
  validatePlayerConfiguration,
  validateRouteSpec,
} from '../playground/validation';
export { mergeConfigurationLayers, mergeObjectSpecs } from '../playground/composition';
export {
  attributeNames,
  playgroundSelector,
  parsePlaygroundAttributes,
} from '../playground/attributes';
export { PlaygroundRegistry } from '../playground/registry';
export type {
  PlaygroundBinding,
  PlaygroundDiagnostic,
  PlaygroundObject,
  PlaygroundTarget,
} from '../playground/registry';
export { PlaygroundZones } from '../playground/zones';
export type {
  PlaygroundRouteHandle,
  PlaygroundTriggerDetail,
  PlaygroundZoneGeometry,
  ZoneVehicle,
} from '../playground/zones';
export { PlaygroundHud } from '../playground/hud';
export type { PlaygroundHudSnapshot } from '../playground/hud';
export {
  createPlaygroundConfiguration,
  parsePlaygroundConfiguration,
  validatePortableEntry,
  NonSerializableDependencyError,
} from '../playground/configuration';
export type {
  PlaygroundConfiguration,
  PlaygroundConfigurationInput,
  SerializableBinding,
  NonSerializableDependency,
} from '../playground/configuration';
export {
  defaultDriveSettings,
  sfwRuntimeOptions,
  runtimeOptions,
  updateRuntimeOptions,
} from '../playground/runtime-options';
export type {
  DriveSettings,
  RuntimeOptions,
  RuntimeOptionsPatch,
  VehicleHintOptions,
} from '../playground/runtime-options';

export { validateObjectiveSpec } from '../playground/objective-validation';
export { PlaygroundObjectives } from '../playground/objectives';

export {
  optionDefinitions,
  coreOptionEntries,
  optionDefaults,
  optionGroups,
} from '../options/catalog';
export type {
  DialogTab,
  OptionCategory,
  OptionEntry,
  OptionGroup,
  CoreOptionsPatch,
} from '../options/catalog';
export { resolveCoreOptions, visitorSettingsPatch } from '../playground/runtime-options';

export {
  dialogTabs,
  defaultVehicleHint,
  vehicleHintPlacements,
  vehicleHintDismissModes,
} from '../options/catalog';
