import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { afkNotes, mountOnlinePause, pauseNote } from '../../../src/ui/screens/online-pause';
import { endModel } from '../../../src/ui/screens/online-end';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { OnlinePausePorts } from '../../../src/ui/screens/online-pause';

const NONE = { warning: false, left: 0 };
const view = (afk: OnlineView['afk'], rest: Partial<OnlineView> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }],
  phase: 'playing', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '',
  afk, afkEnd: null,
  conn: { phase: 'found', role: 'host', code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0 },
  ...rest,
});

describe('afkNotes (AC-1, AC-4)', () => {
  afterEach(() => setLang('de'));
  it('says nothing while nobody is warned or outside online mode', () => {
    expect(afkNotes('online', view([NONE, NONE]))).toEqual([]);
    expect(afkNotes('bot', view([{ warning: true, left: 9 }, NONE]))).toEqual([]);
  });
  it('tells the idle player in German and English, with the countdown', () => {
    const warned = view([{ warning: true, left: 12 }, NONE]);
    expect(afkNotes('online', warned)).toEqual([{ self: true, text: 'Du bist inaktiv. Bewege dich, um weiterzuspielen.', count: '12 s' }]);
    setLang('en');
    expect(afkNotes('online', warned)).toEqual([{ self: true, text: 'You look inactive. Move to keep playing.', count: '12 s' }]);
  });
  it('names the opponent when it is the other side that is idle', () => {
    setLang('en');
    const notes = afkNotes('online', view([NONE, { warning: true, left: 7 }]));
    expect(notes).toEqual([{ self: false, text: 'Ben looks inactive.', count: '7 s' }]);
    expect(afkNotes('online', view([NONE, { warning: true, left: 7 }], { side: 1 }))[0]!.self).toBe(true);
  });
  it('lists both sides when both are idle, yourself first', () => {
    setLang('en');
    const notes = afkNotes('online', view([{ warning: true, left: 3 }, { warning: true, left: 4 }], { side: 1 }));
    expect(notes.map(n => n.self)).toEqual([true, false]);
  });
});

describe('online overlay AFK element', () => {
  it('announces the warning once and updates the countdown silently (no per-second screen-reader spam)', () => {
    setLang('en');
    const node = (): Record<string, unknown> => ({ hidden: true, textContent: '', setAttribute() {} });
    const els: Record<string, Record<string, unknown>> = { '#op-note': node(), '#op-end': { ...node(), addEventListener() {} }, '#op-afk': node(), '#op-afk-text': node(), '#op-afk-count': node() };
    const root = { hidden: true, querySelector: (sel: string) => els[sel] };
    stubDocument({ getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : root });
    try {
      let online = view([{ warning: true, left: 15 }, NONE]);
      const ctx = fakePorts<OnlinePausePorts>({ session: { mode: 'online' }, query: { get online() { return online; } }, actions: { online: {} } });
      const screen = mountOnlinePause(ctx);
      screen.render();
      expect(root.hidden).toBe(false);
      expect(els['#op-afk']!.hidden).toBe(false);
      expect(els['#op-afk-text']!.textContent).toBe('You look inactive. Move to keep playing.');
      expect(els['#op-afk-count']!.textContent).toBe('15 s');
      const spoken = els['#op-afk-text']!;
      let writes = 0;
      let text = spoken.textContent;
      Object.defineProperty(spoken, 'textContent', { get: () => text, set: v => { writes++; text = v as string; } });
      for (let n = 14; n >= 8; n--) { online = view([{ warning: true, left: n }, NONE]); screen.render(); }
      expect(writes).toBe(0);
      expect(els['#op-afk-count']!.textContent).toBe('8 s');
      online = view([NONE, NONE]); screen.render();
      expect(root.hidden).toBe(true);
      expect(els['#op-afk']!.hidden).toBe(true);
    } finally { vi.unstubAllGlobals(); setLang('de'); }
  });
});

describe('AFK result on the online end screen (282)', () => {
  afterEach(() => setLang('de'));
  const ended = (afkEnd: OnlineView['afkEnd'], side = 0) => endModel('online', view([NONE, NONE], { phase: 'ended', afkEnd, side })).note;
  const scored = { kind: 'scored', winner: 0, basis: 'points', sets: [1, 0], score: [3, 8] } as const;
  it('tells the winner and the idle player apart and shows sets and open-set points', () => {
    setLang('en');
    expect(ended({ ...scored, winner: 0 }, 0)).toBe('Your opponent was away too long. You win the match. Sets 1:0 · open set 3:8');
    expect(ended({ ...scored, winner: 0 }, 1)).toBe('You were away too long. Ann wins the match. Sets 1:0 · open set 3:8');
    setLang('de');
    expect(ended({ ...scored, winner: 0 }, 0)).toContain('Du gewinnst');
  });
  it('explains the untouched and the simultaneous no-result differently', () => {
    setLang('en');
    const a = ended({ kind: 'unscored', reason: 'untouched' }), b = ended({ kind: 'unscored', reason: 'simultaneous' });
    expect(a).toContain('nobody had scored'); expect(b).toContain('same time'); expect(a).not.toBe(b);
    setLang('de');
    expect(ended({ kind: 'unscored', reason: 'untouched' })).not.toBe(ended({ kind: 'unscored', reason: 'simultaneous' }));
  });
  it('leaves other endings to the message', () => {
    expect(endModel('online', view([NONE, NONE], { phase: 'ended', message: 'X' })).note).toBe('X');
  });
});

describe('one countdown at a time while paused with a warning (AC-4)', () => {
  afterEach(() => setLang('de'));
  const paused = (afkLeft: number, pauseLeft: number, rest: Partial<OnlineView> = {}) =>
    view([{ warning: true, left: afkLeft }, NONE], { phase: 'paused-remote', pauseRemote: 'menu', pauseLeft, ...rest });
  it('shows the inactivity count when it runs out first, and leaves the pause count out', () => {
    setLang('en');
    const v = paused(8, 40);
    expect(afkNotes('online', v).map(n => n.count)).toEqual(['8 s']);
    expect(pauseNote('online', v)).not.toMatch(/automatically/);
  });
  it('shows the pause count when that runs out first, and no inactivity count', () => {
    setLang('en');
    const v = paused(20, 5);
    expect(afkNotes('online', v)).toEqual([]);
    expect(pauseNote('online', v)).toMatch(/5/);
  });
  it('shows the inactivity count while the pause countdown is held', () => {
    expect(afkNotes('online', paused(20, 5, { pauseHeld: true }))).toHaveLength(1);
  });
});

describe('departure result on the online end screen', () => {
  afterEach(() => setLang('de'));
  it('shows the actual score and the awarded winner in both languages', () => {
    const departureEnd = { winner: 0, sets: [0, 1], score: [1, 3] } as const;
    const ended = (side: number) => endModel('online', view([NONE, NONE], { phase: 'ended', side, departureEnd })).note;
    setLang('en');
    expect(ended(0)).toBe('Opponent left: win awarded Sets 0:1 · score 1:3');
    expect(ended(1)).toContain('You left: match lost');
    setLang('de');
    expect(ended(0)).toContain('Gegner hat verlassen: Sieg gewertet');
    expect(ended(0)).toContain('0:1');
  });
});
