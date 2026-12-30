import { expect, it } from 'vitest';
import { replayFixture } from '../../support/replay-fixture';
import { ReplayPlayer } from '../../../src/game/replay-player';

it('the viewer loads 36,000 ticks in 120 chunks and ends at tick 0', async () => {
  const { doc } = replayFixture(36000);
  let yields = 0;
  const player = new ReplayPlayer(async () => { yields++; });
  await player.load(doc);
  expect(yields).toBe(120);
  expect(player.tick).toBe(0);
});
it('3152 the first piece is on screen before the whole input text is read, and other work runs between the pieces', async () => {
  const { doc } = replayFixture(900);
  const player = new ReplayPlayer(async () => { seen.push(player.tick); }), seen: number[] = [];
  const loading = player.load(doc);
  expect(player.tick).toBe(300);
  await loading;
  expect(seen).toEqual([300, 600, 900]);
});
it('3152 a replay whose match ends in another state does not load', async () => {
  const { doc } = replayFixture(900);
  const player = new ReplayPlayer();
  await expect(player.load({ ...doc, finalChecksum: (doc.finalChecksum ^ 1) >>> 0 })).rejects.toThrow('checksum');
  player.play(); expect(player.playing).toBe(false);
});
