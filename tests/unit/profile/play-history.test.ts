import { describe, expect, it } from 'vitest';
import { defaultSettings, decodeSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { againMode, firstMatchDue, needsTwoPeople, recordPlay } from '../../../src/profile/play-history';

const history = (lastPlayedMode: ReturnType<typeof defaultSettings>['lastPlayedMode'], playCounts = {}) => ({ ...defaultSettings(), lastPlayedMode, playCounts: { ...defaultSettings().playCounts, ...playCounts } });

describe('again: the mode the home screen repeats (#3080)', () => {
  it('is none for a player without a match, also after an old save', () => {
    expect(againMode(defaultSettings())).toBeNull();
    expect(againMode(decodeSettings('{"mode":"tournament"}', defaultSettings()))).toBeNull();
  });
  it.each(['bot', 'online', '2p', 'tournament', 'bots', 'career'] as const)('is the last played mode: %s', mode => {
    expect(againMode(history(mode, { [mode]: 1, bot: 9, online: 9 }))).toBe(mode);
  });
  it('is none when the last mode cannot be played here, never another mode in its place', () => {
    expect(againMode(history('2p', { '2p': 1, bot: 9 }), { twoPlayers: false })).toBeNull();
    expect(againMode(history('career', { career: 1, bot: 9 }), { career: false })).toBeNull();
    expect(againMode(history('bot', { bot: 1 }), { career: false, twoPlayers: false })).toBe('bot');
    expect(againMode(history('tournament', { tournament: 1, bot: 9 }), { twoPlayers: false })).toBeNull();
  });
  it('locks exactly the modes that two people play on one device (#3164)', () => {
    expect(['2p', 'tournament', 'bot', 'bots', 'online', 'career'].filter(needsTwoPeople)).toEqual(['2p', 'tournament']);
  });
  it('is none after the weekly event, which has its own button', () => {
    expect(againMode(history('event', { event: 1, tournament: 6 }))).toBeNull();
  });
});

describe('play history', () => {
  it('counts starts in settings, survives reload, and saturates safely', () => {
    const st = defaultSettings();
    recordPlay(st, 'online', 'quick'); recordPlay(st, 'online', 'quick'); recordPlay(st, 'event', null);
    expect(st.lastPlayedMode).toBe('event');
    expect(st.playCounts).toMatchObject({ online: 2, event: 1, bot: 0 });
    expect(decodeSettings(encodeSettings(st), defaultSettings())).toEqual(st);
    st.playCounts.online = Number.MAX_SAFE_INTEGER;
    recordPlay(st, 'online', 'quick');
    expect(st.playCounts.online).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('first match of a new player (#2160)', () => {
  const player = (firstMatch: 'due' | 'playing' | null = 'due', purist = false) => ({ firstMatch, purist, profile: { id: 'p' } });
  it('is due after onboarding until the first match starts', () => {
    expect(firstMatchDue(player())).toBe(true);
  });
  it('is over once that match started, and never due without onboarding, in Purist or without a profile', () => {
    expect(firstMatchDue(player('playing'))).toBe(false);
    expect(firstMatchDue(player(null))).toBe(false);
    expect(firstMatchDue(player('due', true))).toBe(false);
    expect(firstMatchDue({ ...player(), profile: null })).toBe(false);
  });
});
