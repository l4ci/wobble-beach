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
