import { test, vi } from 'vitest';
test('follow regressions', async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  try {
    const { RenderCamera } =
      await import('../packages/engine/src/rendering/scene/render-camera.ts');
    vi.stubGlobal('window', {
      scrollX: 0,
      scrollY: 0,
      scrollBy({ left, top }) {
        this.scrollX = Math.max(0, Math.min(this.maxScrollX ?? Infinity, this.scrollX + left));
        this.scrollY = Math.max(0, Math.min(this.maxScrollY ?? Infinity, this.scrollY + top));
      },
    });
    const properties = new Map();
    vi.stubGlobal('document', {
      documentElement: { scrollWidth: 1200, scrollHeight: 800 },
      body: {
        children: [],
        dataset: {},
        style: {
          setProperty: (name, value) => properties.set(name, value),
          removeProperty: (name) => properties.delete(name),
        },
      },
    });
    const renderer = new RenderCamera(true, false, () => {});
    renderer.width = 1200;
    renderer.height = 800;
    renderer.zoom = 28;
    const sim = {
      body: { position: { x: 0, y: -8 } },
      car: { preset: { geometry: { lengthM: 4.43 } } },
      barrier: true,
    };
    const follow = () => RenderCamera.prototype.followDocument.call(renderer, sim);
    const resume = () => RenderCamera.prototype.resumeFollow.call(renderer);
    const check = (condition, message) => {
      if (!condition) throw Error(message);
    };
    check(follow(), 'active drive did not follow');
    check(window.scrollY === 24, 'car should start scrolling at 25% of viewport height');
    sim.body.position.y = -10;
    check(follow(), 'coasting without a held key stopped following');
    check(window.scrollY === 80, 'coasting car did not stay in the safe area');
    window.scrollY += 600;
    const manualPosition = window.scrollY;
    check(!follow(), 'manual scroll did not interrupt follow');
    check(window.scrollY === manualPosition, 'follow fought a manual scroll');
    resume();
    check(follow(), 'driving key did not resume follow');
    check(window.scrollY < manualPosition, 'resume did not bring the car back into view');
    window.scrollX = 0;
    window.scrollY = 0;
    window.maxScrollX = 0;
    window.maxScrollY = 0;
    renderer.originScroll = { x: 0, y: 0 };
    renderer.observedScroll = { x: 0, y: 0 };
    renderer.followInterrupted = false;
    renderer.camera = { x: 0, y: 0 };
    sim.barrier = false;
    sim.body.position = { x: 0, y: -8 };
    check(follow(), 'no-walls drive stopped following on a non-scrollable page');
    check(
      window.scrollY === 0 && renderer.virtualScroll.y === 24,
      'camera did not cover the blocked vertical scroll',
    );
    check(
      Math.abs(renderer.screen(sim.body.position).y - 600) < 0.01,
      'car did not stay inside the vertical safe area',
    );
    check(
      'jrVirtualCamera' in document.body.dataset && properties.size === 0,
      'virtual follow must not write inherited body style variables',
    );
    sim.body.position = { x: 20, y: -8 };
    check(follow(), 'horizontal camera follow stopped');
    check(
      window.scrollX === 0 && renderer.virtualScroll.x === 160,
      'camera did not cover the blocked horizontal scroll',
    );
    check(
      Math.abs(renderer.screen(sim.body.position).x - 1000) < 0.01,
      'car did not stay inside the horizontal safe area',
    );
    sim.body.position = { x: 0, y: 7.142857142857143 };
    check(follow(), 'returning toward the page stopped following');
    check(
      Math.abs(renderer.virtualScroll.y) < 0.01,
      'returning to the page did not reclaim the virtual vertical offset',
    );
    const parked = renderer.screen(sim.body.position);
    renderer.restorePage(sim);
    check(
      Math.abs(renderer.screen(sim.body.position).x - parked.x) < 0.01 &&
        Math.abs(renderer.screen(sim.body.position).y - parked.y) < 0.01,
      'restoring the page moved the parked car on screen',
    );
    check(
      !('jrVirtualCamera' in document.body.dataset) && properties.size === 0,
      'virtual page scene was not restored after driving stopped',
    );
    console.log('Coasting, manual interruption, and virtual follow at scroll limits passed.');
  } finally {
    vi.stubGlobal('window', previousWindow);
    vi.stubGlobal('document', previousDocument);
  }
});
