import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { pauseTitle } from '../../../src/ui/screens/online-pause';

const NONE = { warning: false, left: 0 };
const view = (rest: Partial<OnlineView> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }],
  phase: 'playing', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '',
  afk: [NONE, NONE], afkEnd: null,
  conn: { phase: 'found', role: 'host', code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0 },
  ...rest,
});

describe('online pause board ribbon (#1621 AC-5)', () => {
  afterEach(() => setLang('de'));
  it('names the opponent pause, the lost link and inactivity', () => {
    expect(pauseTitle('online', view({ phase: 'paused-remote', pauseRemote: 'menu' }))).toBe('Gegner pausiert');
    expect(pauseTitle('online', view({ phase: 'reconnecting', reconnectLeft: 12 }))).toBe('Verbindung unterbrochen');
    expect(pauseTitle('online', view({ afk: [{ warning: true, left: 8 }, NONE] }))).toBe('Inaktiv');
    expect(pauseTitle('online', view({ afk: [NONE, { warning: true, left: 8 }] }))).toBe('Inaktiv');
  });
  it('keeps the pause state in the ribbon while an inactivity warning owns the countdown', () => {
    expect(pauseTitle('online', view({ phase: 'paused-remote', pauseRemote: 'focus', pauseLeft: 40, afk: [{ warning: true, left: 8 }, NONE] }))).toBe('Gegner pausiert');
  });
  it('says nothing outside a held online match', () => {
    expect(pauseTitle('online', view())).toBe('');
    expect(pauseTitle('bot', view({ phase: 'paused-remote' }))).toBe('');
  });
  it('has the short titles in English too', () => {
    setLang('en');
    expect(pauseTitle('online', view({ phase: 'paused-remote', pauseRemote: 'menu' }))).not.toBe('Gegner pausiert');
    expect(pauseTitle('online', view({ phase: 'reconnecting' }))).not.toBe('Verbindung unterbrochen');
  });
});
