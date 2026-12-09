import { describe, expect, it } from 'vitest';
import { defaultSettings, decodeSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { firstMatchDue, quickPlayModes, recordPlay } from '../../../src/profile/play-history';

const history = (lastPlayedMode: ReturnType<typeof defaultSettings>['lastPlayedMode'], playCounts = {}) => ({ ...defaultSettings(), lastPlayedMode, playCounts: { ...defaultSettings().playCounts, ...playCounts } });

describe('quick play history', () => {
  it('uses Bot, event, Online for empty and legacy histories', () => {
    expect(quickPlayModes(defaultSettings())).toEqual(['bot', 'event', 'online']);
    expect(quickPlayModes(decodeSettings('{"mode":"tournament"}', defaultSettings()))).toEqual(['bot', 'event', 'online']);
  });
  it('uses the last and most played around the event, including 2 Players and Tournament', () => {
    expect(quickPlayModes(history('tournament', { tournament: 4, '2p': 8, online: 2 }))).toEqual(['tournament', 'event', '2p']);
    expect(quickPlayModes(history('2p', { '2p': 1, tournament: 7 }))).toEqual(['2p', 'event', 'tournament']);
  });
  it('de-duplicates the last and most played with the next played mode, then fallback', () => {
    expect(quickPlayModes(history('online', { online: 10, bots: 4, bot: 1 }))).toEqual(['online', 'event', 'bots']);
    expect(quickPlayModes(history('bot', { bot: 10 }))).toEqual(['bot', 'event', 'online']);
    expect(quickPlayModes(history('online', { online: 10 }))).toEqual(['online', 'event', 'bot']);
  });
  it('never repeats the event when it was played last or most', () => {
    expect(quickPlayModes(history('event', { event: 20, tournament: 6, bots: 4 }))).toEqual(['tournament', 'event', 'bots']);
    expect(quickPlayModes(history('event', { event: 20 }))).toEqual(['bot', 'event', 'online']);
    expect(quickPlayModes(history('2p', { event: 20, bots: 3, '2p': 1 }))).toEqual(['2p', 'event', 'bots']);
  });
  it('reserves an ordinary most-played mode when the last play was the event', () => {
    expect(quickPlayModes(history('event', { event: 1, bot: 20, online: 10 }))).toEqual(['online', 'event', 'bot']);
    expect(quickPlayModes(history('event', { event: 1, bot: 20 }))).toEqual(['online', 'event', 'bot']);
    expect(quickPlayModes(history('event', { event: 1, tournament: 20, bots: 10 }))).toEqual(['bots', 'event', 'tournament']);
  });
  it('offers Career in the last and most played places (#1839)', () => {
    expect(quickPlayModes(history('career', { career: 1, bot: 5 }))).toEqual(['career', 'event', 'bot']);
    expect(quickPlayModes(history('online', { career: 9, online: 2 }))).toEqual(['online', 'event', 'career']);
  });
  it('skips Career where the career is not offered (Purist), as it skips the event (#1839)', () => {
    expect(quickPlayModes(history('career', { career: 9, bot: 5 }), { career: false })).toEqual(['online', 'event', 'bot']);
    expect(quickPlayModes(history('2p', { career: 9, '2p': 1 }), { career: false })).toEqual(['2p', 'event', 'bot']);
  });
  it('breaks count ties by the canonical fallback order without mutating history', () => {
    const st = history('tournament', { bots: 3, '2p': 3, bot: 3, online: 3, tournament: 1 });
    const before = structuredClone(st);
    expect(quickPlayModes(st)).toEqual(['tournament', 'event', 'bot']);
    expect(st).toEqual(before);
  });
  it('counts starts in settings, survives reload, and saturates safely', () => {
    const st = defaultSettings();
    recordPlay(st, 'online'); recordPlay(st, 'online'); recordPlay(st, 'event');
    expect(st.lastPlayedMode).toBe('event');
    expect(st.playCounts).toMatchObject({ online: 2, event: 1, bot: 0 });
    expect(decodeSettings(encodeSettings(st), defaultSettings())).toEqual(st);
    st.playCounts.online = Number.MAX_SAFE_INTEGER;
    recordPlay(st, 'online');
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
