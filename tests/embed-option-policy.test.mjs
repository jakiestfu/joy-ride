import { test } from 'vitest';
import assert from 'node:assert/strict';

test('embed mount fields have explicit portable and host behavior', async () => {
  const { mountOptionNames, mountHostFields, mountOptionPolicy, validateMountHost } =
    await import('../packages/embed/src/contracts.ts');
  const portable = [
    'audioSet',
    'persist',
    'definitions',
    'bindings',
    'player',
    'game',
    'dialog',
    'entry',
    'routes',
    'objectives',
  ];
  const hostOnly = ['host'];
  assert.deepEqual(
    [...mountOptionNames].sort(),
    [...portable, ...hostOnly].sort(),
    'mount accepts only the documented option fields',
  );
  assert.deepEqual(
    [...mountHostFields].sort(),
    hostOnly.sort(),
    'host overrides remain unavailable in portable configuration',
  );
  assert.equal('root' in mountOptionPolicy, false, 'mount has no element-specific root option');
  assert.throws(() => validateMountHost({ shadowDomm: false }), /Unknown host field/);
  assert.throws(() => validateMountHost({ shadowDom: 'false' }), /host.shadowDom/);
});

test('mount rejects the removed settings wrapper before starting a ride', async () => {
  const { mount } = await import('../packages/embed/src/mount.tsx');
  assert.throws(
    () => mount({ settings: { game: { quality: 'low' } } }),
    /Unknown mount option: settings/,
  );
});
