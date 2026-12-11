import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { quickBarModel } from '../../../src/ui/screens/online-quick-bar';

const view = (over: Partial<OnlineView['conn']> = {}, names: [string, string] = ['Ann', 'Ben']): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: names[0], color: 'Orange', country: 'XX', level: null }, { name: names[1], color: 'Blau', country: 'XX', level: null }], phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'waiting', role: 'host', code: 'K7QD', error: null, pairType: null, rematch: { mine: false }, quick: true, alternatives: true, background: true, acceptLeft: null, policy: UNRATED, searchSince: 0, ...over },
});

describe('quickBarModel', () => {
  it('shows the running search with Cancel', () => {
    expect(quickBarModel('bot', view())).toMatchObject({ visible: true, text: 'Suche Gegner …', elapsed: '0:00', canPlay: false });
  });
  it('shows the opponent and the seconds left on a match found; the host can play', () => {
    expect(quickBarModel('bot', view({ phase: 'found', acceptLeft: 12 }))).toMatchObject({ visible: true, text: 'Ben · 12 s', canPlay: true });
  });
  it('names the host to the guest, who can say yes too', () => {
    expect(quickBarModel('bot', view({ phase: 'found', role: 'guest', acceptLeft: 9 }))).toMatchObject({ text: 'Ann · 9 s', canPlay: true });
  });
  it('is invisible in the online match and without a background search', () => {
    expect(quickBarModel('online', view()).visible).toBe(false);
    expect(quickBarModel('bot', view({ background: false })).visible).toBe(false);
    expect(quickBarModel('bot', view({ phase: 'idle', background: false, quick: false })).visible).toBe(false);
  });
});

describe('the name', () => {
  it('stays plain text in the model: the bar writes it with textContent, so <img> is never markup', () => {
    const m = quickBarModel('bot', view({ phase: 'found', acceptLeft: 3 }, ['Ann', '<img src=x>']));
    expect(m.text).toBe('<img src=x> · 3 s');
  });
});


it('shows the same elapsed search clock in the background (#2310)', () => {
  expect(quickBarModel('bot', view({ searchSince: 5000 }), 5999).elapsed).toBe('0:00');
  expect(quickBarModel('bot', view({ searchSince: 5000 }), 6000).elapsed).toBe('0:01');
  expect(quickBarModel('bot', view({ searchSince: 5000 }), 70000).elapsed).toBe('1:05');
});
