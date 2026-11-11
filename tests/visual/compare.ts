import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/**
 * Second, local criterion next to the global ratio of 0.001. The ratio alone lets a localised change of
 * about 1000 pixels pass on desktop (1280x800), enough to hide a wrong icon or a missing glyph.
 * Measured on all 366 reference comparisons in four projects (2026-11-11): the largest connected group of
 * differing pixels is 241 (a stable drift on the profile, stats and replay screens, ratio about 0.0004, at
 * 166,267 in profile-settings); 22 scenarios sit between 235 and 241. 300 keeps a margin above that and cuts
 * the desktop allowance to under a third. Renew those references first if you want to lower it.
 */
export const MAX_CLUSTER = 300;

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
