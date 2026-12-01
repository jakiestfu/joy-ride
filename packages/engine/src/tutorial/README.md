# Tutorials

`Tutorial<Context>` is a framework-independent sequencer driven by simulation seconds.
`CanvasTutorial` owns a `CanvasWorld` and adds scene transitions and an instruction presenter. See `/learn/` for the playable driving school and
`apps/site/src/learn-lessons.ts` for scene and action examples.

```ts
import { CanvasTutorial, holdFor, sequence, until } from '@joy-ride/engine/tutorial';
import type { CanvasWorld } from '@joy-ride/engine/engine';

const lesson = new CanvasTutorial(canvas, {
  continueOnHorn: true,
  level: { version: 1, spawn: { position: { x: 0, y: 0 } }, objects: [] },
  steps: [
    { id: 'welcome', title: 'Welcome.', body: 'Get comfortable.' },
    {
      id: 'burnout',
      title: 'Leave your signature.',
      body: 'Hold W and Space while stopped for two seconds.',
      keys: ['W + SPACE'],
      action: holdFor<CanvasWorld>(
        'Burn out for 2 seconds',
        2,
        (runtime) => runtime.world.sim.car.burnout,
      ),
      onBeforeStep(runtime, { signal }) {
        // Add objects with runtime.addObject(...) or liquids with runtime.addLiquid(...).
        // Return a cleanup function for resources outside the scene.
        // Async setup is supported; use signal to cancel pending work on seek/dispose.
        if (signal.aborted) return;
      },
    },
  ],
  onBeforeStep(runtime, visit) {
    /* shared setup, after scene reset, before step setup */
  },
  onChange(state) {
    /* update optional host controls / accessible text / timeline */
  },
});

lesson.tutorial.continue(); // Advance a text-only step or an action in the "completed" phase.
lesson.tutorial.skip(); // Any unfinished active step; records "skipped" rather than "completed".
lesson.tutorial.goTo(1); // Fade out, clean up, rebuild the scene, recreate the evaluator, fade in.
lesson.tutorial.restart(); // Clear results and start again.
lesson.dispose(); // Aborts setup, runs cleanup, disposes the world and rendering resources.
```

Steps accept `id`, `title`, `body`, optional `keys`, `action`, `duration`, and
`onBeforeStep`. `CanvasTutorialStep` also accepts a full `scene` definition and an
optional `drawGround` painter for markers. IDs must be unique. Per-step scenes are
independent: absent a `scene`, the original base level is restored on every entry.
Targets, pools, effects, vehicle motion and action progress reset on seek/retry.
Previous hooks clean up in reverse order before the next scene is built.

Actions have a readable `label` and `create(context)` factory returning an evaluator
`(seconds) => boolean | number`. Return `true` or progress `>= 1` to enter the
`completed` phase. The goal stays completed until `continue()` advances to the next
step, including after the final action. No timer advances a completed goal. The
factory runs after setup and creates fresh local state on each visit. `until(label,
check)` wraps a simple predicate or progress check. `holdFor(label, seconds,
predicate)` accumulates time satisfying a condition; `{ continuous: true }` resets
the timer when that condition stops. Text-only steps wait for `continue()` unless
`duration` is supplied; reaching that duration also waits for Continue. Durations and fades pause with the simulation; no wall-clock
timers are used. Actions are evaluated only after fade-in, against the latest physics.

Use `sequence(label, actions)` for multi-part lessons. Each stage's evaluator is
created only when that stage starts, so a distance or duration starts counting at
the right moment. Finished stages stay latched, and seeking/retrying rebuilds the
whole sequence. Presenters can use `action.stages` and normalized progress to show
the current objective. For example:

```ts
sequence<CanvasWorld>('Pour and revisit', [
  holdFor('Pour oil', 1, (r) => !!r.world.sim.lastInput.oil),
  until('Leave the puddle', (r) => !r.isTouchingLiquid('oil')),
  until('Drive back through it', (r) => !r.world.sim.lastInput.oil && r.isTouchingLiquid('oil')),
]);
```

`CanvasWorld.isTouchingLiquid(source)` samples actual wheel contact with live pools,
including user-poured liquids. Residue and tracks never satisfy it. The Learn oil
lesson also requires driving 10 metres clear before returning. Scene hooks set up
objects and pools; the sequence itself stays independent of the page or renderer.

`continueOnHorn: true` lets a fresh H press advance a completed lesson. It never
skips an unfinished goal, and holding H cannot run through several lessons. The
host may also call `tutorial.continue()` from a button or another input. Learn
keeps a clickable alternative for touch and keyboard access, disables the P pause
shortcut with `world: { pauseShortcut: false }`, and has no pause/resume UI.

The runner exposes `snapshot` (`phase`, `index`, `elapsed`, `progress`, `opacity`,
`results`, `error`) and `step`. `onChange` reports lifecycle changes and percentage
progress, avoiding per-frame UI rendering. Draw from `snapshot` for frame-accurate
opacity. `onComplete` fires once per completed run. Setup/action failures enter
`error`; seek/retry to recover. Hooks returning after cancellation still have their
cleanup called. Setup callbacks should honor their `AbortSignal` before mutating
the world after an await.

By default, instructions follow the car in screen space, stay upright at a fixed reading size,
and draw over scene effects without a panel, border, or dialog chrome. Text and
CTAs share one car-attached layout. The callout stays within the viewport
and fades between steps. Lettering and CTAs have no outline or text shadow. `theme` and `setTheme()` use the site’s light/dark palette.
`onCallout(layout)` supplies CSS-pixel bounds and opacity for host-owned buttons
inside the callout. The canvas world and its objects remain independent of DOM UI.
Set `placement: 'split'` for a stable instruction area centered in the right half
of a desktop viewport, with a stacked layout on narrow screens. `/learn/` uses
this layout and frames the car in the left half. Instructions stay in screen space
over one continuous world surface, which scrolls and zooms uniformly beneath both
halves. The header and fixed lesson bar overlay a full-screen canvas. Learn places
its own readouts above the bar, with scenery continuing behind it.

`world: { safeArea: { bottom: 60 } }` reserves CSS pixels for host UI without reducing
the canvas or clipping scenery. Update measured insets with `runtime.setSafeArea({ bottom })`;
`runtime.getSafeViewport()` returns the available `{ x, y, width, height }` for camera
framing and overlays. Tutorial lettering honors those bounds; use them to place host-owned readouts and controls.
Learn measures the fixed bar with a resize observer, so its safe area follows layout changes.

Learn uses a plain light/dark background. Its lesson geometry and objects are supplied by the level; decorative ground materials and ambient parking scenery are not part of the engine.
