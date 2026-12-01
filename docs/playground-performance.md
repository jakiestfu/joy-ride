# Performance checks

Run `pnpm check:performance:cpu` for CPU regression checks, or
`pnpm check:performance` to include rendered browser checks. The browser checks
start or reuse the test-only Vite server at `http://127.0.0.1:5174/`. The Next.js
site runs independently on port 5173 and is not needed for these checks.

## CPU checks

The playground benchmark measures the real fixed-step clock, eight vehicle
simulations, object discovery, parking zones, and HUD updates at 25, 250, and
1,000 objects. It also verifies that unchanged frames avoid repeated DOM work.

```sh
pnpm bench:playground
node scripts/playground-benchmark.ts --check
node scripts/playground-benchmark.ts --label=after --output=/tmp/playground.json
```

The contact benchmark checks nearby, distant, and moved artwork collisions,
then measures contact processing at the same scene sizes:

```sh
node scripts/dom-contacts-benchmark.ts
```

| Objects | Combined frame p95 | Contact step p95 |
| ------: | -----------------: | ---------------: |
|      25 |               2 ms |             1 ms |
|     250 |               4 ms |             2 ms |
|   1,000 |              12 ms |             4 ms |

These are generous CPU regression limits. The synthetic DOM excludes browser
layout, paint, GPU work, and audio, so passing does not guarantee a frame rate.
The harness loads current TypeScript through Vite middleware without opening a
port. JSON reports include sample counts, nearest-rank percentiles, work
counters, and environment details. Save reports before and after a change using
the same machine and harness.

## Browser checks

`pnpm check:performance` measures real fire, destruction, clipped SVG paint, and
vehicle entrance scenes. `pnpm bench:article` measures the article stress scene.
See the [article benchmark](performance/article-benchmark.md) and
[browser audit](performance/cross-browser-audit.md) for those workflows.

For an interactive object or liquid-contact diagnostic, run
`node scripts/browser-fixtures.ts` and open the testing server's fixture:

```text
http://127.0.0.1:5174/fixtures/playground-performance.html?objects=250
```

Choose `objects=25`, `250`, or `1000`. Add `scenario=paint-donut` or
`scenario=mixed-stress` for liquid contact checks. The fixture loads current
source, warms for ten seconds, then measures ten seconds. Optional
`profile=1` records inclusive method timings; `stages=1` records stage counters.
Instrumentation adds overhead, so use the same flags for comparisons.

Keep the tab visible and use the same browser, viewport, device pixel ratio,
and quality. Repeat samples and retain every valid result. Reports include
motion, visibility, frame intervals, long tasks, memory, and stage counters;
invalid or backgrounded runs should be discarded. Frame intervals measure
presentation scheduling, not isolated GPU time.
