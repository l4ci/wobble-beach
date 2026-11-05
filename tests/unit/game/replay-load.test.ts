import { expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { replayFixture } from '../../support/replay-fixture';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { replayMatch } from '../../../src/sim/replay';

it('measures the existing full-pass baseline and the chunked viewer load for 36,000 ticks', async () => {
  const { log, doc } = replayFixture(36000);
  replayMatch(log); // warm the unchanged baseline
  const start = performance.now(); replayMatch(log); const baseline = performance.now() - start;
  let chunkStart = performance.now(), maxChunk = 0, yields = 0;
  const player = new ReplayPlayer(async () => {
    maxChunk = Math.max(maxChunk, performance.now() - chunkStart); yields++;
    chunkStart = performance.now();
  });
  const loadStart = performance.now(); await player.load(doc); const load = performance.now() - loadStart;
  console.log(JSON.stringify({ ticks: doc.length, baselineFullPassMs: baseline, viewerLoadMs: load, maxChunkMs: maxChunk, yields }));
  expect(yields).toBe(120); expect(player.tick).toBe(0);
});
