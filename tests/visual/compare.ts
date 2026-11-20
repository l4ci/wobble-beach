import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/**
 * Second, local criterion next to the global ratio of 0.001. The ratio alone lets a localised change of
 * about 1000 pixels pass on desktop (1280x800), enough to hide a wrong icon or a missing glyph.
 * Measured 2026-11-20 on 526 compares with renewed references: 10 full runs (3 quiet, 6 under load with
 * 8-12 busy loops, 3 and 4 workers) were all green. The only non-zero compares were the sunglasses
 * highlight, in every run: largest cluster 4 (main-menu-pill-guest|signed-in-portrait at 191,433), 2
 * (mode-select at 397,576), 1 (main-menu-pill-*-compact at 419,197); highest ratio 0.000015.
 * Against the 140 stale references from before the renewal (a drawn icon instead of an emoji, sand
 * decorations, a news badge digit, a wider pill) the old limit of 300 let 134 through. Their largest
 * clusters: 4 of 2-4, 5 of 6, 20 of 7, 16 of 9-20, 23 of 21-60, 66 of 61-300, 6 above 300.
 * That noise had a cause in the harness: a viewport resize ticked the game clock once per poll, so the menu
 * character ended one animation frame apart between runs. Since the resize ticks exactly once and the unread
 * news count is seeded, every one of the 526 compares is exactly zero, also in a full gate under load
 * (2026-11-20). The limit went 300 -> 6 -> 2. The badge digit drift had clusters of 4 to 5, which 6 let through.
 * 2 keeps a reserve for one stray pixel pair from a browser update. If a run shows any non-zero cluster,
 * find its cause before you raise this.
 */
export const MAX_CLUSTER = 2;

export interface Cluster {
  /** Number of changed pixels in the connected group. */
  size: number;
  /** Top-left corner of the group's bounding box. */
  x: number;
  y: number;
}

/**
 * Largest 8-connected group of changed pixels. `mask[i]` is 1 for a changed pixel. The mask is consumed.
 * Iterative flood fill: a full-screen change must not overflow the call stack.
 */
export function largestCluster(mask: Uint8Array, width: number, height: number): Cluster {
  let best: Cluster = { size: 0, x: 0, y: 0 };
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    let size = 0, minX = width, minY = height;
    mask[start] = 0;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width, y = (i - x) / width;
      size++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const n = ny * width + nx;
          if (!mask[n]) continue;
          mask[n] = 0;
          stack.push(n);
        }
      }
    }
    if (size > best.size) best = { size, x: minX, y: minY };
  }
  return best;
}

export async function diffPng(a: Buffer, b: Buffer): Promise<{ ratio: number; cluster: Cluster; diff: Buffer }> {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) {
    throw new Error(`size mismatch: ${pa.width}x${pa.height} vs ${pb.width}x${pb.height}`);
  }
  const diff = new PNG({ width: pa.width, height: pa.height });
  const changed = pixelmatch(pa.data, pb.data, diff.data, pa.width, pa.height, { threshold: 0.1 });
  // pixelmatch paints counted pixels in diffColor (255,0,0); unchanged pixels are faded grey and anti-aliased ones yellow.
  const mask = new Uint8Array(pa.width * pa.height);
  if (changed > 0) {
    for (let i = 0; i < mask.length; i++) {
      const o = i * 4;
      mask[i] = diff.data[o] === 255 && diff.data[o + 1] === 0 && diff.data[o + 2] === 0 ? 1 : 0;
    }
  }
  return { ratio: changed / (pa.width * pa.height), cluster: largestCluster(mask, pa.width, pa.height), diff: PNG.sync.write(diff) };
}
