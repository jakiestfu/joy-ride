import { test } from 'vitest';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  attributeNames,
  definePlayground,
  mergeObjectSpecs,
  parsePlaygroundAttributes,
  PlaygroundConfigurationError,
  validateObjectSpec,
  validateVehicleConfiguration,
  validateVehiclePatch,
  mergeConfigurationLayers,
} from '../packages/engine/src/authoring/config/schema.ts';
test('playground schema regressions', async () => {
  const attrs = (values: Record<string, string>) =>
    ({
      attributes: Object.entries(values).map(([name, value]) => ({ name, value })),
    }) as unknown as Pick<Element, 'attributes'>;
  const invalid = (input: unknown) =>
    assert.throws(() => validateObjectSpec(input), PlaygroundConfigurationError);
  assert.deepEqual(validateObjectSpec(vm.runInNewContext('({breakable:true})')), {
    breakable: true,
  });
  assert.throws(
    () =>
      validateObjectSpec(
        new (class Options {
          breakable = true;
        })(),
      ),
    PlaygroundConfigurationError,
  );
  for (const object of [
    { breakable: true, burnable: { burnSeconds: 12 } },
    { combustible: true, crushable: true },
    { combustible: true, breakable: false, burnable: false },
    { combustible: {}, burnable: true },
    { liquid: { kind: 'paint', color: '#5271ff', distanceM: 30 }, trigger: 'pickup' },
    { trigger: 'pickup', pickupEffectColor: '#349dff', points: 25 },
    { trigger: 'parking', points: 50 },
    { trigger: { when: 'stop', dwellSeconds: 1 }, points: 25 },
    { trigger: { preset: 'pickup' }, pickupEffectColor: [12, 140, 255] },
    { hud: { field: 'speed', unit: 'kmh', precision: 1 } },
  ])
    assert.deepEqual(validateObjectSpec(object), object);
  for (const object of [
    { combustible: true, breakable: true },
    { crushable: {}, breakable: true },
    { crushable: true, solid: true },
    { combustible: 'false' },
    { solid: 'false' },
    { points: NaN },
    { trigger: 'pickup', points: -1 },
    { trigger: 'pickup', pickupEffectColor: 'blue' },
    { trigger: 'pickup', pickupEffectColor: [0, Infinity, 1] },
    { breakable: { health: 0 } },
    { vehicle: 'mazda-mx5-nd-2019', liquid: 'oil' },
    { liquid: 'oil', breakable: true },
    { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject' } } },
    { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'rocket', liquid: 'oil' } } },
    { vehicle: 'mazda-mx5-nd-2019', slots: { 10: { action: 'eject', liquid: 'oil' } } },
    { liquid: { kind: 'paint', color: '#abc' } },
    { paint: true },
    { trigger: { when: 'stop', dwellSeconds: -1 } },
    { hud: { field: 'fps', unit: 'kmh' } },
    { hud: { field: 'speed', precision: 1.5 } },
    { unknown: true },
    { vehicle: 'mazda-mx5-nd-2019' },
    { hud: { field: 'speed' }, breakable: true },
    { hud: { field: 'health' }, burnable: {} },
    { hud: { field: 'points' }, pushable: true },
    { hud: { field: 'points' }, liquid: { kind: 'paint' } },
    { surface: { texture: 'grid', tileSize: 1 } },
    { surface: { texture: 'grid', pixelRatio: 0.5 } },
    { surface: { texture: 'grid', lineWidth: 0 } },
  ])
    invalid(object);
  const car = {
    vehicle: 'mazda-mx5-nd-2019',
    appearance: 'auto',
    slots: { 1: { action: 'eject', liquid: 'mud', rate: 6 } },
  };
  assert.deepEqual(validateVehicleConfiguration(car), car);
  for (const input of [
    { vehicle: 'mazda-mx5-nd-2019', breakable: true },
    { vehicle: 'mazda-mx5-nd-2019', surface: 'grid' },
    { vehicle: 'mazda-mx5-nd-2019', hud: { field: 'speed' } },
    { vehicle: 'mazda-mx5-nd-2019', trigger: true },
    { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject' } } },
    { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'rocket', liquid: 'oil' } } },
  ])
    assert.throws(() => validateVehicleConfiguration(input), PlaygroundConfigurationError);
  const patch = validateVehiclePatch({ slots: { 1: { amount: 2 } } });
  assert.equal(
    validateVehicleConfiguration(mergeConfigurationLayers(car, patch)).slots?.[1] && true,
    true,
  );
  assert.throws(
    () => validateVehiclePatch({ slots: { 1: { action: 'eject' } } }),
    PlaygroundConfigurationError,
  );
  assert.throws(() => validateObjectSpec({ surface: false }), PlaygroundConfigurationError);
  assert.equal(parsePlaygroundAttributes(attrs({ 'data-jr-surface': 'grid' })), null);
  assert.deepEqual(
    mergeObjectSpecs(
      parsePlaygroundAttributes(
        attrs({
          'data-jr-trigger': 'pickup',
          'data-jr-pickup-effect-color': '#349dff',
          'data-jr-points': '25',
        }),
      ),
    ),
    { trigger: { preset: 'pickup' }, pickupEffectColor: '#349dff', points: 25 },
  );
  const html = parsePlaygroundAttributes(
    attrs({
      'data-jr-breakable': '',
      'data-jr-breakable-health': '80',
      'data-jr-burnable': '',
      'data-jr-burnable-burn-seconds': '12',
    }),
  );
  assert.deepEqual(mergeObjectSpecs(html), {
    breakable: { health: 80 },
    burnable: { burnSeconds: 12 },
  });
  assert.deepEqual(mergeObjectSpecs({ burnable: { burnSeconds: 12 } }, { burnable: true }), {
    burnable: { burnSeconds: 12 },
  });
  assert.deepEqual(mergeObjectSpecs({ burnable: { burnSeconds: 12 } }, { burnable: false }), {
    burnable: false,
  });
  assert.deepEqual(
    mergeObjectSpecs(
      { breakable: true },
      parsePlaygroundAttributes(attrs({ 'data-jr-breakable-health': '50' })),
    ),
    { breakable: { health: 50 } },
  );
  assert.throws(
    () => mergeObjectSpecs({ breakable: true }, { combustible: true }),
    PlaygroundConfigurationError,
  );
  assert.deepEqual(
    parsePlaygroundAttributes(
      attrs({
        'data-jr-liquid': 'paint',
        'data-jr-liquid-color': '#5271ff',
      }),
    ),
    { liquid: { kind: 'paint', color: '#5271ff' } },
  );
  assert.equal(parsePlaygroundAttributes(attrs({ 'data-jr-paint': '' })), null);
  assert.equal(parsePlaygroundAttributes(attrs({ 'data-jr-liquid-pool': '' })), null);
  assert.deepEqual(
    mergeObjectSpecs(
      parsePlaygroundAttributes(
        attrs({ 'data-jr-trigger': 'parking', 'data-jr-trigger-dwell-seconds': '0.6' }),
      ),
    ),
    { trigger: { preset: 'parking', dwellSeconds: 0.6 } },
  );
  assert.equal(
    parsePlaygroundAttributes(
      attrs({ 'data-jr-vehicle': 'mazda-mx5-nd-2019', 'data-jr-slots-1-liquid': 'mud' }),
    ),
    null,
    'vehicle and slot configuration are JS-only',
  );
  assert.deepEqual(
    mergeObjectSpecs(
      parsePlaygroundAttributes(attrs({ 'data-jr-hud': 'speed', 'data-jr-hud-unit': 'kmh' })),
    ),
    { hud: { field: 'speed', unit: 'kmh' } },
  );
  assert.deepEqual(parsePlaygroundAttributes(attrs({ 'data-jr-meta-product-id': 'sku-123' })), {
    meta: { productId: 'sku-123' },
  });
  assert.equal(parsePlaygroundAttributes(attrs({ 'data-object-destructible': '' })), null);
  assert.throws(
    () => parsePlaygroundAttributes(attrs({ 'data-jr-solid': 'yes' })),
    PlaygroundConfigurationError,
  );
  assert.throws(
    () =>
      parsePlaygroundAttributes(
        attrs({ 'data-jr-burnable': 'false', 'data-jr-burnable-burn-seconds': '12' }),
      ),
    PlaygroundConfigurationError,
  );
  assert.throws(
    () => parsePlaygroundAttributes(attrs({ 'data-jr-hud': 'unknown' })),
    PlaygroundConfigurationError,
  );
  assert(attributeNames.includes('data-jr-hud'));
  assert(attributeNames.every((name) => name.startsWith('data-jr-')));
  const triggerClasses = {
    enteredClass: 'entered highlighted',
    dwellingClass: 'waiting',
    successClass: 'done',
  };
  assert.deepEqual(validateObjectSpec({ trigger: triggerClasses }), { trigger: triggerClasses });
  assert.deepEqual(
    mergeObjectSpecs(
      parsePlaygroundAttributes(
        attrs({
          'data-jr-trigger': '',
          'data-jr-trigger-entered-class': 'entered highlighted',
          'data-jr-trigger-dwelling-class': 'waiting',
          'data-jr-trigger-success-class': 'done',
        }),
      ),
    ),
    { trigger: triggerClasses },
  );
  assert.deepEqual(validateObjectSpec({ trigger: { enteredClass: '' } }), {
    trigger: { enteredClass: '' },
  });
  invalid({ trigger: { enteredClass: ['not', 'a string'] } });
  const catalogInput = {
    liquids: { ink: { base: 'paint', color: '#5271ff' as const } },
    vehicles: {
      artist: {
        base: 'mazda-mx5-nd-2019',
        slots: { 1: { action: 'eject' as const, liquid: 'ink' } },
      },
    },
    objects: { wood: { breakable: true, burnable: true } },
    routes: { deliveries: { order: 'ordered' as const, stops: ['collect', 'deliver'] } },
  };
  const catalog = definePlayground(catalogInput);
  assert(Object.isFrozen(catalog));
  assert(Object.isFrozen(catalog.liquids!.ink));
  catalogInput.liquids.ink.base = 'oil';
  assert.equal(catalog.liquids!.ink.base, 'paint');
  assert.throws(
    () => definePlayground({ objects: { fuel: { combustible: true, breakable: true } } } as never),
    PlaygroundConfigurationError,
  );
  assert.throws(
    () => definePlayground({ liquids: { a: { base: 'b' }, b: { base: 'a' } } }),
    PlaygroundConfigurationError,
  );
  assert.throws(
    () => definePlayground({ routes: { broken: { stops: ['a', 'a'] } } }),
    PlaygroundConfigurationError,
  );
  assert.throws(
    () => definePlayground({ liquids: { broken: { base: 'paint', thickness: 2 } } }),
    PlaygroundConfigurationError,
  );
  const own = { meta: { tags: ['one'] } };
  const copy = validateObjectSpec(own);
  own.meta.tags.push('two');
  assert.deepEqual(copy.meta, { tags: ['one'] });
  console.log(
    'Playground schema passed: capability/family exclusivity, attributes, HUD, slots, composition, immutable catalogs and validation.',
  );
  assert.deepEqual(
    parsePlaygroundAttributes(
      attrs({
        'data-jr-texture': 'concrete',
        'data-jr-texture-dirtiness': '0.6',
      }),
    ),
    null,
  );
});
