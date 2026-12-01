// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { createMountedRide, getActive } from '../packages/embed/src/mounted-ride';

vi.mock('@joy-ride/ui/embed-core', () => ({ JoyRide: 'test-drive', VehicleHint: 'test-hint' }));
vi.mock('@joy-ride/ui/theme', () => ({ shadowCss: () => '', syncShadowTheme: () => () => {} }));
vi.mock('@joy-ride/engine/playground', async (importOriginal) => ({
  ...(await importOriginal()),
  PlaygroundRegistry: class {
    dispose() {}
    report = vi.fn();
  },
}));
vi.mock('../packages/embed/src/controller/controller-runtime', () => ({
  createEmbedRuntime: ({ resources, render, onDisposed }) => {
    let stopped = false;
    let resolve;
    const ready = new Promise((done) => {
      resolve = done;
    });
    const controller = {
      ready,
      dispose() {
        stopped = true;
        resources.dispose();
      },
    };
    return {
      controller,
      get stopped() {
        return stopped;
      },
      connect: () => resources.own(() => onDisposed(controller)),
      presentation: () => ({ settings: {}, preset: {}, popover: { anchor: null }, embed: {} }),
      onReady: () => {
        resolve(controller);
        render();
      },
    };
  },
}));

afterEach(() => getActive()?.dispose());

test('a replacement ready world owns its entrance after Strict Mode interrupts the first one', async () => {
  let rendered;
  const unmount = vi.fn();
  const ride = createMountedRide({}, () => ({
    render: (tree) => {
      rendered = tree;
    },
    unmount,
  }));
  const createSession = () => {
    let finish;
    const world = { sim: { paused: true }, renderer: { setVehicleArrivalOpacity: vi.fn() } };
    const drive = {
      getPlayground: () => ({ world }),
      enterAt: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const props = rendered.props.children[0].props;
    props.ref.current = drive;
    props.onReady(world);
    return { world, drive, finish: (result) => finish(result) };
  };
  const first = createSession();
  await ride.ready;
  await vi.waitFor(() => expect(first.drive.enterAt).toHaveBeenCalledOnce());
  expect(first.world.sim.paused).toBe(false);

  // React replays the session effects after readiness; controller.ready stays resolved.
  const replacement = createSession();
  await vi.waitFor(() => expect(replacement.drive.enterAt).toHaveBeenCalledOnce());
  expect(replacement.world.sim.paused).toBe(false);
  first.finish('interrupted');
  await Promise.resolve();
  expect(first.world.renderer.setVehicleArrivalOpacity).not.toHaveBeenCalled();
  expect(replacement.world.renderer.setVehicleArrivalOpacity).not.toHaveBeenCalled();

  replacement.finish('completed');
  await vi.waitFor(() => expect(rendered.props.children[1].props.active).toBe(true));
  expect(replacement.world.renderer.setVehicleArrivalOpacity).toHaveBeenCalledExactlyOnceWith(1);

  // Late completion from a disposed session must not render or reveal anything.
  const pending = createSession();
  expect(rendered.props.children[1].props.active).toBe(false);
  await vi.waitFor(() => expect(pending.drive.enterAt).toHaveBeenCalledOnce());
  ride.dispose();
  pending.finish('completed');
  await Promise.resolve();
  expect(pending.world.renderer.setVehicleArrivalOpacity).not.toHaveBeenCalled();
  expect(unmount).toHaveBeenCalledOnce();
  expect(getActive()).toBeUndefined();
  expect(document.querySelector('[data-jr-embed]')).toBeNull();
});
