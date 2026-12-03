// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, createContext, createElement, createRef, StrictMode, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { JoyRide } from '../packages/embed/src/react';
import { createPlaygroundConfiguration } from '../packages/engine/src/authoring/config/configuration';

const { mounts, behavior } = vi.hoisted(() => ({
  mounts: [],
  behavior: { setupError: null, render: null },
}));

vi.mock('../packages/embed/src/mounted-ride', () => ({
  mount: vi.fn(),
  getActive: vi.fn(),
  createMountedRide: (options, createPresentation) => {
    if (behavior.setupError) throw behavior.setupError;
    const host = document.createElement('div');
    host.dataset.testRide = '';
    document.body.append(host);
    let resolve, reject;
    const ready = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    let controller;
    const onRenderError = vi.fn((error) => {
      reject(error);
      queueMicrotask(() => controller.dispose());
    });
    const presentation = createPresentation(host, onRenderError);
    controller = {
      ready,
      updateSettings: vi.fn(),
      dispose: vi.fn(() => {
        presentation.unmount();
        host.remove();
        reject(new Error('Disposed'));
      }),
    };
    mounts.push({
      options,
      controller,
      onRenderError,
      render: presentation.render,
      resolve: () => resolve(controller),
      reject,
    });
    presentation.render(
      behavior.render ? createElement(behavior.render) : createElement('span', null, 'Live ride'),
    );
    return controller;
  },
}));

let root, container;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mounts.length = 0;
  behavior.setupError = null;
  behavior.render = null;
  container = document.createElement('main');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test('native React owns one live portal after StrictMode replay and ignores disposed readiness', async () => {
  const onReady = vi.fn(),
    onError = vi.fn(),
    ref = createRef();
  const initialOptions = { player: { vehicle: 'porsche-911-997' } };
  await act(() =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(JoyRide, { initialOptions, onReady, onError, ref }),
      ),
    ),
  );
  expect(mounts).toHaveLength(2);
  expect(mounts[0].controller.dispose).toHaveBeenCalledOnce();
  expect(document.querySelectorAll('[data-test-ride]')).toHaveLength(1);
  expect(document.body.textContent).toBe('Live ride');
  expect(ref.current).toBe(mounts[1].controller);
  await act(() => {
    mounts[0].resolve();
    mounts[1].resolve();
  });
  expect(onReady).toHaveBeenCalledExactlyOnceWith(mounts[1].controller);
  expect(onError).not.toHaveBeenCalled();
});

test('live settings update without remounting when parent configuration objects change', async () => {
  const initialOptions = { game: { masterVolume: 0 } };
  const firstSettings = { game: { quality: 'medium' } };
  const onReady = vi.fn();
  await act(() =>
    root.render(createElement(JoyRide, { initialOptions, settings: firstSettings, onReady })),
  );
  const ride = mounts[0].controller;
  const settings = { game: { quality: 'low' } };
  await act(() =>
    root.render(
      createElement(JoyRide, {
        initialOptions: { game: { masterVolume: 1 } },
        settings,
        onReady,
      }),
    ),
  );
  expect(mounts).toHaveLength(1);
  expect(mounts[0].options).toBe(initialOptions);
  expect(ride.updateSettings).toHaveBeenLastCalledWith(settings);
  await act(() => root.unmount());
  expect(ride.dispose).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-test-ride]')).toBeNull();
  await act(() => mounts[0].resolve());
  expect(onReady).not.toHaveBeenCalled();
});

test('readiness failures reach the latest error callback', async () => {
  const onError = vi.fn();
  await act(() => root.render(createElement(JoyRide, { onError })));
  const error = new Error('Renderer unavailable');
  await act(() => mounts[0].reject(error));
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
});

test('synchronous setup failures reach onError without leaving a host or controller', async () => {
  const error = new TypeError('Invalid mount configuration');
  behavior.setupError = error;
  const onError = vi.fn(),
    onReady = vi.fn(),
    ref = createRef();
  await act(() => root.render(createElement(JoyRide, { onError, onReady, ref })));
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
  expect(onReady).not.toHaveBeenCalled();
  expect(mounts).toHaveLength(0);
  expect(ref.current).toBeNull();
  expect(document.querySelector('[data-test-ride]')).toBeNull();
});

test('a portal render failure before readiness rejects initialization and releases the ride', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const error = new Error('Initial presentation failed');
  behavior.render = () => {
    throw error;
  };
  const onError = vi.fn(),
    onReady = vi.fn(),
    ref = createRef();
  await act(() => root.render(createElement(JoyRide, { onError, onReady, ref })));
  expect(mounts).toHaveLength(1);
  expect(mounts[0].onRenderError).toHaveBeenCalledExactlyOnceWith(error);
  expect(mounts[0].controller.dispose).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
  expect(onReady).not.toHaveBeenCalled();
  expect(ref.current).toBeNull();
  expect(document.querySelector('[data-test-ride]')).toBeNull();
});

test('a portal render failure after readiness reaches the latest callback and clears the controller', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const initialError = vi.fn(),
    latestError = vi.fn(),
    onReady = vi.fn(),
    ref = createRef();
  await act(() => root.render(createElement(JoyRide, { onError: initialError, onReady, ref })));
  const mounted = mounts[0];
  await act(() => mounted.resolve());
  expect(onReady).toHaveBeenCalledExactlyOnceWith(mounted.controller);
  await act(() => root.render(createElement(JoyRide, { onError: latestError, onReady, ref })));
  const error = new Error('Updated presentation failed');
  const Broken = () => {
    throw error;
  };
  await act(() => mounted.render(createElement(Broken)));
  expect(mounts).toHaveLength(1);
  expect(mounted.onRenderError).toHaveBeenCalledExactlyOnceWith(error);
  expect(mounted.controller.dispose).toHaveBeenCalledOnce();
  expect(initialError).not.toHaveBeenCalled();
  expect(latestError).toHaveBeenCalledExactlyOnceWith(error);
  expect(ref.current).toBeNull();
  expect(document.querySelector('[data-test-ride]')).toBeNull();
});

test('portal presentation inherits and updates host React context without remounting', async () => {
  const Theme = createContext('fallback');
  behavior.render = () => createElement('span', null, useContext(Theme));
  const render = (value) => createElement(Theme.Provider, { value }, createElement(JoyRide));
  await act(() => root.render(render('host-dark')));
  expect(document.body.textContent).toBe('host-dark');
  await act(() => root.render(render('host-light')));
  expect(document.body.textContent).toBe('host-light');
  expect(mounts).toHaveLength(1);
});

test('invalid live settings reach onError while the current ride remains usable', async () => {
  const onError = vi.fn(),
    ref = createRef();
  await act(() => root.render(createElement(JoyRide, { onError, ref })));
  const ride = mounts[0].controller;
  const error = new Error('Invalid quality');
  ride.updateSettings.mockImplementationOnce(() => {
    throw error;
  });
  await act(() =>
    root.render(
      createElement(JoyRide, {
        onError,
        ref,
        settings: { game: { quality: 'invalid' } },
      }),
    ),
  );
  expect(onError).toHaveBeenCalledExactlyOnceWith(error);
  expect(ref.current).toBe(ride);
  expect(ride.dispose).not.toHaveBeenCalled();
  const settings = { game: { quality: 'low' } };
  await act(() => root.render(createElement(JoyRide, { onError, ref, settings })));
  expect(ride.updateSettings).toHaveBeenLastCalledWith(settings);
  expect(mounts).toHaveLength(1);
});

test('React applies SFW defaults at mount while explicit initial options win', async () => {
  const initialOptions = Object.freeze({
    player: Object.freeze({ vehicle: 'mazda-mx5-nd-2019' }),
    game: Object.freeze({ autoPaint: true }),
    dialog: Object.freeze({ showLogo: true }),
  });
  await act(() => root.render(createElement(JoyRide, { preset: 'sfw', initialOptions })));
  const resolved = mounts[0].options;
  expect(resolved.player).toBe(initialOptions.player);
  expect(resolved.game).toMatchObject({
    autoPaint: true,
    vehicleDestructible: false,
    toolsEnabled: false,
  });
  expect(resolved.dialog).toMatchObject({ showLogo: true, showGithub: false });
  expect(initialOptions.game).toEqual({ autoPaint: true });
  expect(initialOptions.dialog).toEqual({ showLogo: true });

  await act(() =>
    root.render(createElement(JoyRide, { initialOptions: { game: { autoPaint: false } } })),
  );
  expect(mounts).toHaveLength(1);
  expect(mounts[0].options).toBe(resolved);
  await act(() => root.render(createElement(JoyRide, { key: 'new-ride' })));
  expect(mounts).toHaveLength(2);
  expect(mounts[0].controller.dispose).toHaveBeenCalledOnce();
  expect(mounts[1].options).toEqual({});
});

test('a preset preserves saved playground configuration and its explicit settings', async () => {
  const initialOptions = createPlaygroundConfiguration({
    player: { vehicle: 'mazda-mx5-nd-2019' },
    game: { autoPaint: true, masterVolume: 0 },
  });
  await act(() => root.render(createElement(JoyRide, { preset: 'sfw', initialOptions })));
  expect(mounts[0].options).toMatchObject({
    format: initialOptions.format,
    version: initialOptions.version,
    player: { vehicle: 'mazda-mx5-nd-2019' },
    game: { autoPaint: true, masterVolume: 0 },
  });
  expect(mounts[0].options.game).toEqual(initialOptions.game);
});

test('an unknown React preset reaches onError before any ride or host is created', async () => {
  const onError = vi.fn();
  await act(() => root.render(createElement(JoyRide, { preset: 'unknown', onError })));
  expect(onError).toHaveBeenCalledOnce();
  expect(onError.mock.calls[0][0]).toBeInstanceOf(RangeError);
  expect(mounts).toHaveLength(0);
  expect(document.querySelector('[data-test-ride]')).toBeNull();
});

test('initial requireFocus and autoFocus props maps to the shared game option without mutating authored options', async () => {
  const initialOptions = { game: { masterVolume: 0.25 } };
  const hint = { text: 'Focus to drive' };
  await act(() =>
    root.render(createElement(JoyRide, { initialOptions, requireFocus: hint, autoFocus: true })),
  );
  expect(mounts[0].options.game).toEqual({
    masterVolume: 0.25,
    requireFocus: hint,
    autoFocus: true,
  });
  expect(initialOptions.game).toEqual({ masterVolume: 0.25 });
});
