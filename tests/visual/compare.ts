import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type TestInfo } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** Compare or renew a project-specific reference; aliases never own or rewrite their target's PNG. */
export async function expectMatchesRef(info: TestInfo, name: string, png: Buffer, options: { sameAs?: string } = {}): Promise<void> {
  const refs = join(import.meta.dirname, '__refs__');
  const refPath = join(refs, `${options.sameAs ?? name}-${info.project.name}.png`);
  if (process.env.UPDATE_REFS) {
    if (options.sameAs) return;
    await mkdir(refs, { recursive: true });
    await writeFile(refPath, png);
    console.log(`updated ref ${refPath}`);
    return;
  }
  let expected: Buffer;
  try {
    expected = await readFile(refPath);
  } catch {
    throw new Error(`missing ref ${refPath}; run pnpm test:visual:refs`);
  }
  // Looping specs compare several captures in one test: keep each one's diagnostics.
  const dir = info.outputPath('pixels', name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'ref.png'), expected);
  await writeFile(join(dir, 'build.png'), png);
  const { ratio, cluster, diff } = await diffPng(expected, png);
  await writeFile(join(dir, 'diff.png'), diff);
  console.log(`${name} @${info.project.name}: ratio ${ratio.toFixed(6)} cluster ${cluster.size} at ${cluster.x},${cluster.y}`);
  expect(ratio).toBeLessThanOrEqual(THRESHOLD);
  expect(cluster.size, `${name}: ${cluster.size} connected changed pixels at ${cluster.x},${cluster.y} (limit ${MAX_CLUSTER})`).toBeLessThanOrEqual(MAX_CLUSTER);
  if (classify(ratio, cluster.size) === 'drift') {
    // Machine-readable, parsed by scripts/gate-lib.mjs (parseDrift).
    console.log(`DRIFT ${name} @${info.project.name} ratio ${ratio.toFixed(6)} cluster ${cluster.size} at ${cluster.x},${cluster.y}`);
    info.annotations.push({ type: 'drift', description: `cluster ${cluster.size} at ${cluster.x},${cluster.y}, ratio ${ratio.toFixed(6)}; renew the reference in the round-end batch` });
  }
}

/** Global limit on the share of differing pixels (pixelmatch threshold 0.1). */
export const THRESHOLD = 0.001; // measured noise floor is <= 3e-4

/**
 * Two levels, both on the largest connected group of changed pixels (second criterion next to the ratio: the ratio
 * alone lets a change of about 1000 pixels pass on desktop, enough to hide a wrong icon or a missing glyph).
 * - FAIL above `MAX_CLUSTER` = 300 (or a ratio above THRESHOLD). Against the 140 stale references from before the
 *   2026-11-20 renewal this limit let 134 through; 6 had clusters above 300. A limit of 2 or 6 turned every small
 *   visible change (a badge digit has clusters of 4-5) into a red gate, which costs more time than it saves.
 * - DRIFT above `DRIFT_CLUSTER` = 2, inside the fail limits: the compare passes and is reported (`DRIFT ...` line,
 *   Playwright annotation, gate summary and history). Drift is renewed in one batch at the end of a round.
 * The old noise was a harness fault (a viewport resize ticked the game clock once per poll, the news badge count was
 * unseeded). Since 2026-11-20 all 526 compares are exactly zero, also in a full gate under load, so any drift
 * is a real visible change whose reference was not renewed, or a new noise source. Find the cause before you renew.
 */
export const MAX_CLUSTER = 300;
export const DRIFT_CLUSTER = 2;

export type Verdict = 'clean' | 'drift' | 'fail';

/** The level of one compare: fail beyond the global limits, drift above DRIFT_CLUSTER, else clean. */
export function classify(ratio: number, clusterSize: number): Verdict {
  if (ratio > THRESHOLD || clusterSize > MAX_CLUSTER) return 'fail';
  return clusterSize > DRIFT_CLUSTER ? 'drift' : 'clean';
}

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
