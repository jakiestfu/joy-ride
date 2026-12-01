/** Canonical authoring facade. Implementation modules keep parsing, validation and composition independent. */
export type * from './contracts';
export { PlaygroundConfigurationError } from './validation-values';
export {
  validateObjectPatch,
  validateObjectSpec,
  validateVehiclePatch,
  validateVehicleConfiguration,
  validatePlayerConfiguration,
  validateRouteSpec,
} from './validation';
export { mergeConfigurationLayers, mergeObjectSpecs } from './composition';
export {
  attributeNames,
  playgroundSelector,
  parsePlaygroundAttributes,
} from '../bindings/attributes';
export { definePlayground } from './definitions';

export { validateObjectiveSpec } from './objective-validation';
