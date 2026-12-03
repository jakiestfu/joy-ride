/** Objects, zones and objectives share attributes, bindings and portable configuration. */
export { definePlayground } from '../authoring/config/definitions';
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
} from '../authoring/config/contracts';
export { PlaygroundConfigurationError } from '../authoring/config/validation-values';
export {
  validateObjectPatch,
  validateObjectSpec,
  validateVehiclePatch,
  validateVehicleConfiguration,
  validatePlayerConfiguration,
  validateRouteSpec,
} from '../authoring/config/validation';
export { mergeConfigurationLayers, mergeObjectSpecs } from '../authoring/config/composition';
export {
  attributeNames,
  playgroundSelector,
  parsePlaygroundAttributes,
} from '../authoring/bindings/attributes';
export { PlaygroundRegistry } from '../authoring/bindings/registry';
export type {
  PlaygroundBinding,
  PlaygroundDiagnostic,
  PlaygroundObject,
  PlaygroundTarget,
} from '../authoring/bindings/registry';
export { PlaygroundZones } from '../authoring/interactions/zones';
export type {
  PlaygroundRouteHandle,
  PlaygroundTriggerDetail,
  PlaygroundZoneGeometry,
  ZoneVehicle,
} from '../authoring/interactions/zones';
export { PlaygroundHud } from '../authoring/bindings/hud';
export type { PlaygroundHudSnapshot } from '../authoring/bindings/hud';
export {
  createPlaygroundConfiguration,
  parsePlaygroundConfiguration,
  validatePortableEntry,
  NonSerializableDependencyError,
} from '../authoring/config/configuration';
export type {
  PlaygroundConfiguration,
  PlaygroundConfigurationInput,
  SerializableBinding,
  NonSerializableDependency,
} from '../authoring/config/configuration';
export {
  defaultDriveSettings,
  sfwRuntimeOptions,
  runtimeOptions,
  updateRuntimeOptions,
} from '../options/runtime-options';
export type {
  DriveSettings,
  RuntimeOptions,
  RuntimeOptionsPatch,
  VehicleHintOptions,
} from '../options/runtime-options';

export { validateObjectiveSpec } from '../authoring/config/objective-validation';
export { PlaygroundObjectives } from '../authoring/interactions/objectives';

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
export { resolveCoreOptions, visitorSettingsPatch } from '../options/runtime-options';

export {
  dialogTabs,
  defaultVehicleHint,
  defaultClickToStartHint,
  vehicleHintPlacements,
  vehicleHintDismissModes,
} from '../options/catalog';
