import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { decodeReplay, validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';
import { replayFixture } from '../../support/replay-fixture';
import { previousChecksum, replayWithPreviousBot } from './support/legacy-replay';

// #881: a replay stores the seed, the rules and the human inputs only. The bot is recomputed on playback, and the
// final checksum decides whether the replay still matches the sim (ReplayService.verify). #770 changed the bot.
describe('bot replays across #770', () => {
  const stored = JSON.parse(readFileSync(new URL('../../fixtures/replays/before-770-bot.json', import.meta.url), 'utf8')) as ReplayDoc;
  it('a bot replay stored before #770 is a valid document with a bot mode and no bot version', () => {
    expect(validateReplayDoc(stored)).toBe(true);
    expect(stored.rules.mode).toBe('bot');
    expect(stored).not.toHaveProperty('botVersion');
  });
  it('still reproduces its recorded checksum with the previous bot and checksum', () => {
    expect(previousChecksum(replayWithPreviousBot(decodeReplay(stored)))).toBe(stored.finalChecksum);
  });
  it('no longer matches the current sim, so ReplayService.verify answers "checksum" and the list says it cannot be played', () => {
    expect(checksumMatch(replayMatch(decodeReplay(stored)))).not.toBe(stored.finalChecksum);
  });
  it('a bot replay recorded by the current sim reproduces its checksum', () => {
    const { doc } = replayFixture(600);
    expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(doc.finalChecksum);
  });
});
