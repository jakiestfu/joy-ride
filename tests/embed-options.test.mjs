import assert from 'node:assert/strict';
import { test, vi } from 'vitest';

test('SFW preset accepts overrides without repeating defaults', async () => {
  const { default: JoyRide } = await import('../packages/embed/src/index.tsx');
  const { defaultDriveSettings, updateRuntimeOptions } =
    await import('../packages/engine/src/public/playground.ts');
  const overrides = {
    player: { vehicle: 'mazda-mx5-nd-2019' },
    game: { autoPaint: true },
    dialog: { showLogo: true },
  };
  const options = JoyRide.getMountPreset('sfw', overrides);
  assert.equal(options.player.vehicle, 'mazda-mx5-nd-2019');
  assert.equal(options.game.autoPaint, true);
  assert.equal(options.dialog.showLogo, true);
  assert.equal(options.dialog.showGithub, false);
  assert.equal(options.game.vehicleDestructible, false);
  assert.equal(options.game.toolsEnabled, false);
  assert.equal(options.dialog.showVehicleNames, false);
  assert.equal(options.game.deform, false);
  assert.equal(options.game.sparks, false);
  assert.equal('workMode' in options, false);
  assert.deepEqual(overrides, {
    player: { vehicle: 'mazda-mx5-nd-2019' },
    game: { autoPaint: true },
    dialog: { showLogo: true },
  });
  const resolved = updateRuntimeOptions(defaultDriveSettings, {
    game: options.game,
    dialog: options.dialog,
  });
  assert.equal(resolved.showLogo, true);
  assert.equal(resolved.showGithub, false);
  assert.equal(resolved.vehicleDestructible, false);
  assert.equal(resolved.toolsEnabled, false);
  assert.throws(() => JoyRide.getMountPreset('unknown'), /Unknown Joy Ride preset/);
});

test('script tag mount attributes parse defaults, presets, and JSON options', async () => {
  const { parseScriptMountOptions, parseScriptUnmountOptions } =
    await import('../packages/embed/src/startup/script-mount.ts');
  const script = (attrs) => ({
    getAttribute: (key) => attrs[key] ?? null,
    hasAttribute: (key) => Object.hasOwn(attrs, key),
  });
  assert.equal(parseScriptMountOptions(script({})), null);
  assert.deepEqual(parseScriptMountOptions(script({ 'data-jr-mount': '' })), {});
  assert.deepEqual(parseScriptMountOptions(script({ 'data-jr-mount': 'true' })), {});
  assert.equal(parseScriptMountOptions(script({ 'data-jr-mount': 'false' })), null);
  const options = parseScriptMountOptions(
    script({
      'data-jr-mount-preset': 'sfw',
      'data-jr-mount': JSON.stringify({
        game: { autoPaint: true, sparks: true },
      }),
    }),
  );
  assert.equal(options.game.autoPaint, true);
  assert.equal(options.game.sparks, true);
  assert.equal(options.game.deform, false);
  assert.equal(options.game.toolsEnabled, false);
  assert.deepEqual(
    parseScriptMountOptions(script({ 'data-jr-mount': '', 'data-jr-dialog-theme': 'dark' })),
    { dialog: { dialogTheme: 'dark' } },
  );
  assert.deepEqual(
    parseScriptMountOptions(script({ 'data-jr-mount': '{"dialog":{"dialogTheme":"light"}}' })),
    { dialog: { dialogTheme: 'light' } },
  );
  assert.deepEqual(
    parseScriptMountOptions(
      script({
        'data-jr-mount': '{"dialog":{"dialogTheme":"light"}}',
        'data-jr-dialog-theme': 'dark',
      }),
    ),
    { dialog: { dialogTheme: 'dark' } },
  );
  assert.deepEqual(
    parseScriptMountOptions(
      script({
        'data-jr-mount': '{"dialog":{"accentColor":"#112233"}}',
        'data-jr-accent-color': '#e8c344',
        'data-jr-dialog-font-family': 'inherit',
      }),
    ),
    { dialog: { accentColor: '#e8c344', dialogFontFamily: 'inherit' } },
  );
  assert.throws(
    () => parseScriptMountOptions(script({ 'data-jr-mount': '', 'data-jr-accent-color': 'red' })),
    /accent-color/,
  );
  assert.deepEqual(
    parseScriptMountOptions(
      script({
        'data-jr-mount': '{"persist":{"vehicle":true,"audio":false}}',
        'data-jr-persist-vehicle': 'false',
        'data-jr-persist-audio': '',
      }),
    ),
    { persist: { vehicle: false, audio: true } },
  );
  assert.throws(
    () => parseScriptMountOptions(script({ 'data-jr-mount': '', 'data-jr-persist-audio': 'yes' })),
    /persist-audio/,
  );
  assert.throws(
    () => parseScriptMountOptions(script({ 'data-jr-mount': '', 'data-jr-dialog-theme': 'neon' })),
    /dialog-theme/,
  );
  assert.throws(() => parseScriptMountOptions(script({ 'data-jr-mount': '{bad' })), SyntaxError);
  assert.deepEqual(parseScriptUnmountOptions(script({})), { route: false, remove: false });
  assert.deepEqual(parseScriptUnmountOptions(script({ 'data-jr-unmount': '' })), {
    route: true,
    remove: true,
  });
  assert.deepEqual(parseScriptUnmountOptions(script({ 'data-jr-unmount': 'route' })), {
    route: true,
    remove: false,
  });
  assert.deepEqual(parseScriptUnmountOptions(script({ 'data-jr-unmount': 'route remove' })), {
    route: true,
    remove: true,
  });
  assert.throws(
    () => parseScriptUnmountOptions(script({ 'data-jr-unmount': 'timer' })),
    /route, remove/,
  );
});

test('declarative mount disposes on SPA navigation and script removal, then remounts on reinsertion', async () => {
  const { installDeclarativeMounts } =
    await import('../packages/embed/src/startup/script-mount.ts');
  let notifyMutation;
  class FakeMutationObserver {
    constructor(callback) {
      notifyMutation = callback;
    }
    observe() {}
  }
  vi.stubGlobal('MutationObserver', FakeMutationObserver);
  try {
    const location = { href: 'https://example.test/play' };
    const history = {
      pushState(_state, _unused, url) {
        location.href = new URL(url, location.href).href;
      },
      replaceState(_state, _unused, url) {
        location.href = new URL(url, location.href).href;
      },
    };
    const originalPushState = history.pushState;
    const listeners = new Map();
    const win = {
      location,
      history,
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name) => listeners.delete(name),
    };
    const makeScript = () => ({
      isConnected: true,
      nodeType: 1,
      matches: () => true,
      querySelector: () => null,
      getAttribute: (name) =>
        ({ 'data-jr-mount': '', 'data-jr-unmount': 'route remove' })[name] ?? null,
      hasAttribute: (name) => name === 'data-jr-mount' || name === 'data-jr-unmount',
    });
    const scripts = [makeScript()];
    const doc = {
      readyState: 'complete',
      documentElement: {},
      querySelectorAll: () => scripts.filter((script) => script.isConnected),
    };
    const calls = [];
    let disposals = 0;
    const api = {
      active: undefined,
      mount(options) {
        calls.push(options);
        const callbacks = [];
        const controller = {
          on: (_name, callback) => callbacks.push(callback),
          dispose() {
            disposals++;
            api.active = undefined;
            for (const callback of callbacks) callback();
          },
        };
        api.active = controller;
        return controller;
      },
    };

    installDeclarativeMounts(api, doc, win);
    await Promise.resolve();
    assert.equal(calls.length, 1);
    history.replaceState(null, '', '/play');
    assert.equal(disposals, 0, 'same-URL router state updates keep the ride mounted');
    history.pushState(null, '', '/other');
    assert.equal(disposals, 1, 'pushState navigation disposes immediately');
    assert.equal(history.pushState, originalPushState, 'history methods are restored');
    await Promise.resolve();
    assert.equal(calls.length, 1, 'the original script does not remount on the next route');

    scripts[0].isConnected = false;
    scripts.push(makeScript());
    notifyMutation([{ addedNodes: [scripts[1]] }]);
    assert.equal(calls.length, 2, 'a new script remounts even though its module was cached');
    scripts[1].isConnected = false;
    notifyMutation([{ addedNodes: [] }]);
    assert.equal(disposals, 2, 'removing the owning script disposes the ride');
    await Promise.resolve();
    assert.equal(api.active, undefined);

    scripts.push(makeScript());
    notifyMutation([{ addedNodes: [scripts[2]] }]);
    assert.equal(calls.length, 3);
    location.href = 'https://example.test/another';
    notifyMutation([{ addedNodes: [] }]);
    assert.equal(
      disposals,
      3,
      'DOM changes catch a URL change if a router retained History methods',
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
