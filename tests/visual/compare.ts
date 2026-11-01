import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export async function diffPng(a: Buffer, b: Buffer): Promise<{ ratio: number; diff: Buffer }> {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) {
    throw new Error(`size mismatch: ${pa.width}x${pa.height} vs ${pb.width}x${pb.height}`);
  }
  const diff = new PNG({ width: pa.width, height: pa.height });
  const changed = pixelmatch(pa.data, pb.data, diff.data, pa.width, pa.height, { threshold: 0.1 });
  return { ratio: changed / (pa.width * pa.height), diff: PNG.sync.write(diff) };
}
