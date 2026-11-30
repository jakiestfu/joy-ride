/* global document, location, requestAnimationFrame, URLSearchParams, window, console */
const target = document.querySelector('#target');
const repeats = Math.max(
  1,
  Math.min(4, Number(new URLSearchParams(location.search).get('repeats') ?? 4)),
);
target.textContent = 'BREAKABLE FIRE SPREADS THROUGH EVERY PIECE OF THIS HEADING · '.repeat(
  repeats,
);
const profile = new URLSearchParams(location.search).has('profile');
if (profile) {
  window.__drivePerf = {};
  window.__driveDrawCounts = {};
}
const refresh = await import('/@react-refresh');
refresh.default.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
const { DomCollisions } = await import('../../../../game/src/physics/dom-collisions.ts');
const prepare = DomCollisions.prototype.prepare;
DomCollisions.prototype.prepare = function (...args) {
  window.__breakableCollisions = this;
  return prepare.apply(this, args);
};
const api = (await import('../../../../embed/src/index.tsx')).default;
const ride = api.mount({
  game: { masterVolume: 0, idleSound: false, quality: 'medium', viewportWalls: true },
});
await ride.ready;
const collisions = window.__breakableCollisions;
const button = document.querySelector('#measure');
const result = document.querySelector('#result');
const pieces = () =>
  (collisions?.runs ?? [])
    .filter((run) => run.root === target)
    .flatMap((run) => run.glyphs.flatMap((glyph) => glyph.fragments ?? []));
const sample = () => {
  const count = pieces().length;
  if (count < repeats * 65) return requestAnimationFrame(sample);
  result.textContent = `Ready: ${count} fragments`;
  button.disabled = false;
};
requestAnimationFrame(sample);
button.addEventListener('click', () => {
  button.disabled = true;
  const fragments = pieces();
  const rect = target.getBoundingClientRect();
  collisions.applyAreaImpact(
    { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    {
      radiusPx: Math.hypot(rect.width, rect.height),
      coreRadiusPx: 0,
      damage: 0,
      impulse: 0.01,
      ignite: true,
    },
  );
  const initialBurning = collisions.artworkFire.burning.size;
  const initialDetached = fragments.filter((piece) => piece.detached).length;
  const initialBitmaps = fragments.filter((piece) => piece.bitmap).length;
  result.textContent = `Ignited ${initialBurning} of ${fragments.length} fragments; warming for 3 seconds…`;
  if (profile) {
    window.__drivePerf = {};
    window.__driveDrawCounts = {};
  }
  let first, previous, measuringAt;
  const frames = [];
  let minimumBurning = initialBurning;
  const frame = (now) => {
    first ??= now;
    const burning = collisions.artworkFire.burning.size;
    if (now - first >= 3000) {
      if (measuringAt === undefined) console.timeStamp('JR_BENCHMARK_START');
      measuringAt ??= now;
      minimumBurning = Math.min(minimumBurning, burning);
      if (previous !== undefined) frames.push(now - previous);
      if (now - measuringAt >= 5000) {
        console.timeStamp('JR_BENCHMARK_END');
        const sorted = [...frames].sort((a, b) => a - b);
        const elapsed = frames.reduce((sum, value) => sum + value, 0);
        const fps = (frames.length * 1000) / elapsed;
        const p95FrameMs = sorted[Math.ceil(sorted.length * 0.95) - 1];
        result.textContent = JSON.stringify(
          {
            scenario: 'flaming breakable artwork',
            fragments: fragments.length,
            initialBurning,
            initialDetached,
            initialBitmaps,
            minimumBurning,
            frames: frames.length,
            fps,
            p95FrameMs,
            p99FrameMs: sorted[Math.ceil(sorted.length * 0.99) - 1],
            framesOver33_3Ms: frames.filter((value) => value > 33.3).length,
            pass:
              initialBurning >= repeats * 65 &&
              initialDetached >= initialBurning * 0.9 &&
              initialBitmaps >= initialBurning * 0.9 &&
              minimumBurning >= initialBurning * 0.7 &&
              fps >= 59.5 &&
              p95FrameMs < 20,
            stages: window.__drivePerf,
            counts: window.__driveDrawCounts,
          },
          null,
          2,
        );
        return;
      }
    }
    previous = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});
window.addEventListener('pagehide', () => ride.dispose(), { once: true });
