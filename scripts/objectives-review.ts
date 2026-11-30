import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const url = `http://127.0.0.1:5173/@fs${root}/packages/ui/tests/browser/fixtures/objectives.html`;
const response = await fetch(url);
assert(response.ok, 'Reuse the site server on port 5173');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => !!window.objectiveReview);
  try {
    await page.evaluate(() => window.objectiveReview.run());
  } catch (error) {
    console.error(
      await page.evaluate(() => ({
        goals: Object.fromEntries(
          Object.entries(window.objectiveReview.goals).map(([id, goal]) => [id, goal.state]),
        ),
        points: window.objectiveReview.world.points,
        completed: window.objectiveReview.completed,
      })),
    );
    throw error;
  }
  const result = await page.evaluate(() => ({
    goals: Object.fromEntries(
      Object.entries(window.objectiveReview.goals).map(([id, goal]) => [id, goal.state]),
    ),
    points: window.objectiveReview.world.points,
    completed: window.objectiveReview.completed,
    exported: window.objectiveReview.scene.objectives.exportObjectives(),
  }));
  for (const [id, state] of Object.entries(result.goals))
    assert.equal(state[0].complete, true, `${id} completes through real gameplay`);
  for (const id of ['collect', 'collect-display', 'crush', 'break', 'ignite', 'score', 'delivery'])
    assert.equal(
      result.completed.filter((value) => value === id).length,
      1,
      `${id} completes once`,
    );
  assert.equal(result.points, 100);
  await page.screenshot({ path: '/tmp/objectives-complete.png' });
  const lifecycle = await page.evaluate(() => {
    const r = window.objectiveReview;
    const saved = r.session.handle.saveState();
    if (!saved) throw new Error('Checkpoint unavailable');
    const before = r.completed.length;
    r.session.handle.reset();
    const reset = Object.values(r.goals).every((goal) => goal.state[0].current === 0);
    r.session.handle.restoreState(saved);
    saved.dispose();
    const restored = Object.values(r.goals).every((goal) => goal.state[0].complete);
    return { reset, restored, eventsBefore: before, eventsAfter: r.completed.length };
  });
  assert(lifecycle.reset && lifecycle.restored);
  assert.equal(lifecycle.eventsBefore, lifecycle.eventsAfter);
  const roundtrip = await page.evaluate(
    async ({ root, goals }) => {
      window.objectiveReview.session.dispose();
      // @fs fixtures bypass Vite's HTML preamble injection; the public controller loads React UI.
      const { default: RefreshRuntime } = await import(
        new URL('/@react-refresh', location.origin).href
      );
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (type) => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: JoyRide } = await import(`/@fs${root}/packages/embed/src/index.tsx`);
      const ride = JoyRide.mount({
        persist: { vehicle: false, audio: false },
        game: { masterVolume: 0, autoPaint: false },
        objectives: goals,
      });
      await ride.ready;
      const output = ride.exportConfiguration();
      ride.dispose();
      return output.objectives;
    },
    { root, goals: result.exported },
  );
  assert.deepEqual(roundtrip, result.exported);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      goals: result.goals,
      points: result.points,
      completed: result.completed,
      lifecycle,
      roundtrip: true,
      errors,
    }),
  );
} finally {
  await browser.close();
}
