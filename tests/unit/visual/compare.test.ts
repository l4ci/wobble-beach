import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { DRIFT_CLUSTER, MAX_CLUSTER, THRESHOLD, classify, diffPng, largestCluster } from '../../visual/compare';

const W = 1280, H = 800;

function image(paint: (set: (x: number, y: number) => void) => void): Buffer {
  const png = new PNG({ width: W, height: H });
  png.data.fill(255);
  paint((x, y) => { const o = (y * W + x) * 4; png.data[o] = png.data[o + 1] = png.data[o + 2] = 0; });
  return PNG.sync.write(png);
}

describe('diffPng cluster', () => {
  it('finds nothing in identical images', async () => {
    const a = image(() => {});
    expect((await diffPng(a, a)).cluster.size).toBe(0);
  });

  it('measures a square block below the global ratio but above the cluster limit', async () => {
    const block = image(set => { for (let y = 100; y < 120; y++) for (let x = 200; x < 220; x++) set(x, y); });
    const { ratio, cluster } = await diffPng(image(() => {}), block);
    expect(ratio).toBeLessThan(0.001);
    expect(cluster).toEqual({ size: 400, x: 200, y: 100 });
    expect(cluster.size).toBeGreaterThan(MAX_CLUSTER);
  });

  it('passes a cluster at the fail limit and fails one pixel above it', async () => {
    const run = (n: number) => image(set => { for (let i = 0; i < n; i++) set(200 + i, 100); });
    const atLimit = (await diffPng(image(() => {}), run(MAX_CLUSTER))).cluster.size;
    const above = (await diffPng(image(() => {}), run(MAX_CLUSTER + 1))).cluster.size;
    expect(atLimit).toBe(MAX_CLUSTER);
    expect(above).toBe(MAX_CLUSTER + 1);
    expect(classify(0, atLimit)).toBe('drift');
    expect(classify(0, above)).toBe('fail');
  });

  it('keeps scattered pixels apart and joins diagonal neighbours', async () => {
    const scattered = image(set => { for (let i = 0; i < 100; i++) set(i * 10, 50); });
    expect((await diffPng(image(() => {}), scattered)).cluster.size).toBe(1);
    const diagonal = image(set => { for (let i = 0; i < 30; i++) set(300 + i, 300 + i); });
    expect((await diffPng(image(() => {}), diagonal)).cluster.size).toBe(30);
  });

  it('survives a full-screen change without recursion limits', async () => {
    const all = image(set => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y); });
    expect((await diffPng(image(() => {}), all)).cluster.size).toBe(W * H);
  });
});

describe('classify', () => {
  it('has the two levels the docs state', () => {
    expect(THRESHOLD).toBe(0.001);
    expect(DRIFT_CLUSTER).toBe(2);
    expect(MAX_CLUSTER).toBe(300);
  });

  it('is clean up to the drift level and drift one pixel above it', () => {
    expect(classify(0, 0)).toBe('clean');
    expect(classify(0, DRIFT_CLUSTER)).toBe('clean');
    expect(classify(0, DRIFT_CLUSTER + 1)).toBe('drift');
  });

  it('is drift up to the fail limit and fail above it', () => {
    expect(classify(0.0005, MAX_CLUSTER)).toBe('drift');
    expect(classify(0.0005, MAX_CLUSTER + 1)).toBe('fail');
  });

  it('fails on the ratio alone, also with a tiny cluster', () => {
    expect(classify(THRESHOLD, 1)).toBe('clean');
    expect(classify(THRESHOLD + 1e-9, 1)).toBe('fail');
  });
});

describe('largestCluster', () => {
  it('reports the larger of two groups with its top-left corner', () => {
    const mask = new Uint8Array(10 * 10);
    for (const [x, y] of [[1, 1], [2, 1]]) mask[y * 10 + x] = 1;
    for (const [x, y] of [[6, 5], [7, 5], [7, 6]]) mask[y * 10 + x] = 1;
    expect(largestCluster(mask, 10, 10)).toEqual({ size: 3, x: 6, y: 5 });
  });
});
