# Frame pacing

How to measure frame pacing in a match, and the measurement behind the decision not to share curve samples in the water drawing (#2651, 20 December 2026, main at `b01cfdcb3`).

The FPS counter in the settings is not a pacing tool. Its milliseconds are all loop work of half a second divided by the painted frames, so it hides single slow frames, and in a paused match it also counts the callbacks that painted nothing.

## Method

```
WB_DEBUG_HOOK=1 pnpm exec vite build --minify false --outDir <dir>
node scripts/frame-pacing.mjs --dist <dir> --out pacing.json
node scripts/frame-pacing.mjs --dist <dir> --dist <other build> --hz 60 --profile --out profile.json
```

`scripts/frame-pacing.mjs` starts a fresh browser for every run, seeds `Math.random`, turns all graphics options on, enters the scene and records every frame callback for 10 seconds. A callback counts as a paint when it clears the visible canvas, so frames skipped by the 30 Hz resting cap (`RESTING_DRAW_HZ`) are listed on their own. Several `--dist` builds run interleaved.

| Term | Meaning |
| --- | --- |
| CPU | Main-thread time of all frame callbacks of one refresh. Rasterizing in the GPU process is not in it. |
| Interval | Time between the starts of two callbacks |
| Missed | Refreshes that passed without a callback |

At 60 Hz the callbacks are the browser's own frames, so a busy compositor shows up as a missed refresh. The test machine has no 120 Hz display. There the script calls the game from a timer grid of 8.33 ms on the main thread while the browser still composites at 60 Hz. The 120 Hz rows show whether the main thread keeps up; GPU presentation at 120 Hz is not measured. Chromium's uncapped mode was no way around this: headless, it stalls for about 25 ms after a paint even on a page that draws one circle.

`--profile` samples the CPU every 0.1 ms and adds up the time spent in the water code. Its overhead stays out of the pacing numbers because it is a separate run.

## What draws the water

Every match has an arena, and arenas draw their own water in `src/render/arenas/illustration.ts` (`wavelets`, `seashore`, `surf`). `drawBackground` draws its three wave rows and the shoreline only without an arena: in the attract match, in menus other than home, in older recordings, and when the arena art failed to load. The table calls the two paths *arena* (beach) and *plain*.

## Pacing

Three runs of 10 seconds per row, as lowest to highest run, in milliseconds. Apple M4 Pro, macOS, headless Chromium 156 with Metal, 1280 × 720 at pixel density 2, noon. Play is bot against bot. The celebration is the end of a two-player match with about 25 pieces of confetti still falling at the end of the run. Other programs were running: the load average was between 4 and 34 on 12 cores.

| Path | Scene | Hz | Paints/s | CPU per paint, mean | CPU p95 | CPU p99 | CPU per skipped frame, mean | Interval p95 | Interval p99 | Missed per run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| arena | play | 60 | 60 | 0.97 to 1.43 | 2.42 to 2.60 | 2.73 to 3.45 | n/a | 20.4 to 22.6 | 20.7 to 22.9 | 0, 0, 0 of 600 |
| arena | play | 120 | 120 | 0.77 to 0.85 | 1.41 to 1.70 | 2.04 to 2.13 | n/a | 9.9 to 10.0 | 10.2 to 10.2 | 1, 1, 1 of 1200 |
| arena | celebration | 60 | 30 | 1.59 to 2.17 | 2.61 to 3.46 | 3.12 to 4.13 | 0.49 to 0.64 | 20.6 to 22.8 | 21.4 to 24.2 | 0, 0, 0 of 600 |
| arena | celebration | 120 | 30 | 1.25 to 2.22 | 2.63 to 3.15 | 3.03 to 3.47 | 0.14 to 0.26 | 9.3 to 9.8 | 10.0 to 10.3 | 0, 0, 0 of 1200 |
| arena | paused | 60 | 30 | 1.23 to 2.20 | 2.66 to 3.07 | 3.00 to 3.31 | 0.24 to 0.39 | 18.8 to 20.7 | 19.0 to 21.9 | 0, 0, 0 of 600 |
| arena | paused | 120 | 30 | 0.97 to 1.33 | 2.21 to 2.75 | 2.68 to 3.11 | 0.10 to 0.14 | 9.1 to 9.7 | 9.5 to 10.0 | 0, 0, 0 of 1200 |
| plain | play | 60 | 60 | 1.00 to 1.06 | 2.04 to 2.42 | 2.48 to 2.90 | n/a | 19.9 to 22.1 | 20.9 to 22.3 | 0, 0, 0 of 600 |
| plain | play | 120 | 120 | 0.62 to 0.85 | 1.02 to 2.29 | 1.71 to 2.60 | n/a | 9.9 to 10.1 | 10.2 to 10.7 | 1, 0, 0 of 1200 |
| plain | celebration | 60 | 30 | 0.69 to 1.58 | 0.89 to 2.92 | 0.96 to 3.42 | 0.26 to 0.54 | 20.2 to 20.6 | 21.1 to 21.8 | 0, 0, 0 of 600 |
| plain | celebration | 120 | 30 | 0.71 to 0.80 | 0.83 to 0.98 | 0.88 to 1.05 | 0.10 to 0.13 | 9.4 to 9.5 | 9.9 to 10.0 | 0, 0, 0 of 1200 |
| plain | paused | 60 | 30 | 0.57 to 0.84 | 0.69 to 1.00 | 0.72 to 1.20 | 0.14 to 0.22 | 19.9 to 22.4 | 20.7 to 23.4 | 0, 0, 0 of 600 |
| plain | paused | 120 | 30 | 0.65 to 0.75 | 0.77 to 0.84 | 0.98 to 1.25 | 0.09 to 0.14 | 9.2 to 9.7 | 9.8 to 9.9 | 0, 0, 0 of 1200 |

The resting cap works at both rates: 30 paints a second, and the gap between two paints has a p99 of 34.1 to 39.2 ms around the intended 33.3 ms. The highest p99 of the CPU time, 4.13 ms, is a quarter of a 60 Hz frame and half of a 120 Hz frame.

## Water and sample reuse

The prototype was a patched copy of the build that computed each wave row and the shoreline once per paint (`drawBackground`, 18 to 8 sine calls per horizontal sample) and shared the shoreline curve between the water fill and both foam edges (arena). Three runs per scene and build at 60 Hz, in microseconds per paint:

| Path | Scene | Water, now | Water, samples shared | Whole canvas frame, now | Whole canvas frame, shared |
| --- | --- | --- | --- | --- | --- |
| arena | play | 111, 83, 78 | 85, 69, 71 | 758, 719, 672 | 813, 602, 574 |
| arena | celebration | 73, 67, 67 | 63, 55, 65 | 484, 470, 505 | 478, 487, 485 |
| arena | paused | 70, 69, 74 | 60, 67, 62 | 599, 545, 632 | 510, 543, 589 |
| plain | play | 33, 40, 30 | 23, 24, 34 | 498, 582, 468 | 501, 436, 719 |
| plain | celebration | 33, 51, 34 | 36, 34, 27 | 429, 517, 492 | 403, 515, 487 |
| plain | paused | 40, 37, 36 | 32, 32, 30 | 577, 499, 532 | 530, 592, 572 |

On average the water takes 77 µs of a paint in an arena and 37 µs on the plain background, at most 0.9 % of a 120 Hz frame. Sharing samples saves about 11 µs and 7 µs, while the whole canvas frame differs by up to 280 µs between runs of the same build. The mean frame went from 598 to 565 µs in the arena and from 510 to 528 µs on the plain background, so the frame time shows no repeatable gain. The fills and strokes stay the same, so the GPU work would not shrink either.

No change: the duplicate loops stay. Measure again if the water gets many more samples or rows, or if a slow phone shows missed refreshes with the sea on that go away with the sea off. Phones were not part of this measurement.
