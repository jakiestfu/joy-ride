import { test } from 'vitest';
import assert from 'node:assert/strict';
test('browser session options regressions', async () => {
  {
    const { normalizeSessionOptions, resolveSessionUpdate } =
      await import('../packages/browser/src/session/session-options.ts');
    const options = normalizeSessionOptions({});
    assert.equal(options.quality, 'high', 'browser sessions default to high visual quality');
    assert.throws(() => normalizeSessionOptions({ quality: null }), /Invalid/);
    assert.throws(() => normalizeSessionOptions({ workMode: {} }), /Unknown/);
    for (const quality of ['low', 'medium', 'high'])
      assert.equal(
        normalizeSessionOptions({ quality }).quality,
        quality,
        'explicit quality is preserved',
      );
    assert.equal(options.initialAngle, 0);
    assert.equal(normalizeSessionOptions({ overlay: true }).initialAngle, -Math.PI / 2);
    assert.equal(normalizeSessionOptions({ showHealthBars: false }).showHealthBars, false);
    assert.equal(
      normalizeSessionOptions({
        accentColor: '#e8c344',
        lighting: { underglow: '#123456' },
      }).lighting.underglow,
      '#123456',
    );
    const sfwGameOptions = { vehicleDestructible: false, toolsEnabled: false };
    const sfw = normalizeSessionOptions(sfwGameOptions);
    assert.equal(sfw.vehicleDestructible, false, 'SFW changes resolved defaults');
    assert.equal(sfw.toolsEnabled, false, 'SFW disables numbered tools');
    assert.equal(normalizeSessionOptions({}).vehicleDestructible, true);
    assert.equal(
      normalizeSessionOptions({ vehicleDestructible: false }).vehicleDestructible,
      false,
      'authored options override defaults',
    );
    const transition = resolveSessionUpdate({}, options, sfwGameOptions);
    assert.equal(transition.options.vehicleDestructible, false);
    assert.deepEqual(transition.authored, sfwGameOptions);
    assert.throws(
      () => resolveSessionUpdate({}, options, { overlay: true }),
      /overlay is fixed at mount/,
    );
    assert.throws(
      () => resolveSessionUpdate({}, options, { overlay: true, initialMode: 'ship' }),
      /overlay is fixed at mount/,
      'multi-field updates retain the existing validation order',
    );
    console.log(
      'Browser session options passed: raw/default precedence, SFW policy, and preview styles.',
    );
  }
});
