import { describe, expect, it } from 'vitest';
import { recordStartedPlay } from '../../../src/app/play-history';
import { BRACKET, RANKED, UNRATED } from '../../../src/config/match-policy';
import type { PlayTile } from '../../../src/config/play-tiles';
import { createFxState } from '../../../src/fx/state';
import { PLAYTEST_RULES, selectPlaytest } from '../../../src/game/playtest';
import { selectTeam } from '../../../src/game/team-match';
import { createAppState, type Session } from '../../../src/game/state';
import { lastPlayTile } from '../../../src/profile/play-history';
import { seededRng } from '../../../src/sim/rng';
import { decodeSettings, defaultSettings, encodeSettings } from '../../../src/storage/settings-codec';

/** The tile a start leaves behind, and what goes to the save. */
function started(change: (s: Session) => void) {
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  change(session);
  const saved: unknown[][] = [];
  recordStartedPlay(session, (...args) => { saved.push(args); });
  return { session, saved };
}
const online = (conn: object) => (s: Session) => { s.mode = 'online'; Object.assign(s.online.conn, conn); };

describe('the tile of the last started match (#3084 AC-5)', () => {
  it.each<[PlayTile, (s: Session) => void]>([
    ['bot', s => { s.mode = 'bot'; }], ['bots', s => { s.mode = 'bots'; }], ['2p', s => { s.mode = '2p'; }], ['tournament', s => { s.mode = 'tournament'; }],
    ['quick', online({ quick: true, policy: UNRATED })], ['ranked', online({ quick: true, policy: RANKED })],
    ['friend', online({ quick: false, policy: UNRATED })], ['cup', online({ quick: false, policy: BRACKET })],
    ['2v2', s => { selectTeam(s, [true, true, false, true], 1); }],
    ['2v2-solo', s => { selectTeam(s, [true, true, false, true], 1, { from: 'solo' }); }],
    ['2v2-room', s => { online({ quick: false, policy: UNRATED })(s); s.online.team = {} as never; }],
    ['pt-bot', s => { selectPlaytest(s, 1); }],
    ['pt-quick', s => { online({ quick: true, policy: UNRATED })(s); s.online.rules = PLAYTEST_RULES; }],
    ['pt-friend', s => { online({ quick: false, policy: UNRATED })(s); s.online.rules = PLAYTEST_RULES; }],
  ])('remembers %s', (tile, change) => {
    const { session, saved } = started(change);
    expect(session.lastPlayTile).toBe(tile);
    expect(saved.at(-1)?.[1]).toBe(tile);
  });

  it('counts two against two as a match, and leaves the Again button on the mode before it (#3327)', () => {
    for (const [bots, mode] of [[[true, true, false, true], 'bot'], [[false, true, false, true], '2p']] as const) {
      const { session, saved } = started(s => { s.lastPlayedMode = 'career'; selectTeam(s, bots, 1, { from: 'solo' }); });
      expect([session.playCounts[mode], session.lastPlayedMode, saved]).toEqual([1, 'career', [[mode, '2v2-solo']]]);
    }
    expect(started(s => { selectTeam(s, [false, true, true, true], 1, { own: null }); }).saved).toEqual([[null, '2v2']]);
  });

  it('survives the save, and an unknown value is dropped', () => {
    const s = { ...defaultSettings(), lastPlayTile: 'ranked' as const };
    expect(decodeSettings(encodeSettings(s), defaultSettings()).lastPlayTile).toBe('ranked');
    expect(decodeSettings('{"lastPlayTile":"chess"}', defaultSettings()).lastPlayTile).toBeUndefined();
    expect(encodeSettings(defaultSettings())).not.toContain('lastPlayTile');
  });

  it('reads an older save by its mode, and has none for a new player or after the weekly event alone', () => {
    const of = (lastPlayedMode: Parameters<typeof lastPlayTile>[0]['lastPlayedMode']) => lastPlayTile({ lastPlayedMode });
    expect([of('online'), of('career'), of('2p'), of('event'), of(null)]).toEqual(['quick', 'career', '2p', null, null]);
    expect(lastPlayTile({ lastPlayedMode: 'event', lastPlayTile: 'run' })).toBe('run');
  });
});
