import { describe, expect, it } from 'vitest';
import stored from '../../fixtures/replays/before-2323-net-squeeze.json';
import fixture from '../../fixtures/replays/net-squeeze-state.json';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { decodeReplay, validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';

const doc = stored as ReplayDoc;

describe('stored net-squeeze replay from sim version 6', () => {
  it('still verifies, including the state immediately before the reported crossing', () => {
    expect(validateReplayDoc(doc)).toBe(true);
    const log = decodeReplay(doc);
    expect(replayMatch(log, fixture.ticks)).toEqual(fixture.state);
    expect(checksumMatch(replayMatch(log))).toBe(1366024756);
    expect(replayMatch(log).score).toEqual([1, 5]);
  });

  it('plays and seeks in the viewer with its original rules and checksum', async () => {
    const player = new ReplayPlayer();
    await player.load(doc);
    player.seek(fixture.ticks + 1);
    expect(player.match.ball.x).toBe(451.8);
    player.seek(player.length);
    expect(checksumMatch(player.match)).toBe(doc.finalChecksum);
    player.seek(fixture.ticks);
    expect(player.match.ball).toEqual(fixture.state.ball);
  });
});
