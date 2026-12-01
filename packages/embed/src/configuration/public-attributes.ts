import { attributeNames } from '@joy-ride/engine/playground';

/** Public HTML authoring vocabulary, grouped by the feature that consumes it. */
export const publicDataAttributes = Object.freeze({
  object: Object.freeze([...attributeNames]),
  entry: Object.freeze([
    'data-jr-entry',
    'data-jr-entry-angle-rad',
    'data-jr-entry-distance-px',
    'data-jr-entry-fade-fraction',
    'data-jr-entry-steer',
    'data-jr-entry-delay-ms',
    'data-jr-entry-speed-mps',
  ]),
  script: Object.freeze([
    'data-jr-mount',
    'data-jr-mount-preset',
    'data-jr-dialog-theme',
    'data-jr-accent-color',
    'data-jr-dialog-font-family',
    'data-jr-persist-vehicle',
    'data-jr-persist-audio',
    'data-jr-unmount',
  ]),
  objective: Object.freeze([
    'data-jr-objective',
    'data-jr-objective-type',
    'data-jr-objective-count',
    'data-jr-objective-points',
    'data-jr-objective-targets',
    'data-jr-objective-order',
    'data-jr-objective-progress',
    'data-jr-objective-event',
  ]),
  route: Object.freeze([
    'data-jr-route',
    'data-jr-route-order',
    'data-jr-route-progress',
    'data-jr-route-event',
  ]),
  presentation: Object.freeze([
    'data-jr-ui',
    'data-jr-foreground',
    'data-jr-camera',
    'data-jr-camera-zoom',
    'data-jr-auto-paint',
  ]),
});

export const publicDataAttributeNames = Object.freeze(Object.values(publicDataAttributes).flat());

/** Arbitrary metadata keys are intentionally open-ended. */
export const publicDataAttributePrefixes = Object.freeze(['data-jr-meta-']);
