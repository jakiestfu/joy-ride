import assert from 'node:assert/strict';
import { test, vi } from 'vitest';

test('dialog theme can override the page or follow its changes', async () => {
  let update;
  let disconnected = false;
  const root = { dataset: { jrTheme: 'dark' }, classList: { contains: () => false } };
  const media = { matches: false, addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal('document', { documentElement: root });
  vi.stubGlobal('window', { matchMedia: () => media });
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback) {
        update = callback;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    },
  );
  try {
    const { syncShadowTheme } =
      await import('../packages/ui/src/components/ui/sync-shadow-theme.ts');
    const host = () => {
      const classes = new Set();
      return {
        classList: {
          toggle(name, enabled) {
            if (enabled) classes.add(name);
            else classes.delete(name);
          },
          contains: (name) => classes.has(name),
        },
      };
    };
    const light = host();
    syncShadowTheme(light, 'light')();
    assert.equal(light.classList.contains('dark'), false);
    const dark = host();
    syncShadowTheme(dark, 'dark')();
    assert.equal(dark.classList.contains('dark'), true);
    const automatic = host();
    const dispose = syncShadowTheme(automatic, 'auto');
    assert.equal(automatic.classList.contains('dark'), true);
    root.dataset.jrTheme = 'light';
    update();
    assert.equal(automatic.classList.contains('dark'), false);
    dispose();
    assert.equal(disconnected, true);
  } finally {
    vi.unstubAllGlobals();
  }
});
