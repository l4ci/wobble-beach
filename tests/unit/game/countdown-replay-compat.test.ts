import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { decodeReplay, encodeReplay, validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';

const stored = JSON.parse(readFileSync(new URL('../../fixtures/replays/before-1889-online.json', import.meta.url), 'utf8')) as ReplayDoc;

describe('recordings across the countdown change (#1889)', () => {
  it('replays an unversioned, finished match to its original checksum and result', async () => {
    expect(validateReplayDoc(stored)).toBe(true);
    expect(stored.rules).not.toHaveProperty('simVersion');
    const log = decodeReplay(stored), m = replayMatch(log);
    expect(checksumMatch(m)).toBe(stored.finalChecksum);
    expect(m.phase).toBe('over');
    expect(m.score).toEqual(stored.score);
    expect(m.sets).toEqual(stored.sets);
    const player = new ReplayPlayer();
    await player.load(stored);
    player.seek(player.length);
    expect(checksumMatch(player.match)).toBe(stored.finalChecksum);
    player.seek(179);
    expect(checksumMatch(player.match)).toBe(checksumMatch(replayMatch(log, 179)));
    player.seek(player.length);
    expect(checksumMatch(player.match)).toBe(stored.finalChecksum);
  });

  it('stamps new recordings with the current simulation version and refuses unknown versions', () => {
    const log = decodeReplay(stored);
    const rules = { ...log.rules }; delete (rules as Record<string, unknown>).simVersion;
    const doc = encodeReplay({ ...log, rules }, { ...stored });
    expect(doc.rules).toHaveProperty('simVersion', 7);
    for (const simVersion of [0, 3, 8, '5', null, 4.5]) {
      expect(validateReplayDoc({ ...doc, rules: { ...doc.rules, simVersion } }), String(simVersion)).toBe(false);
    }
  });
});
