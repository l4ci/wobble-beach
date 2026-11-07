import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { OnlineView, UiContext } from '../../../src/ui/context';
import { afkNotes, mountOnlinePause } from '../../../src/ui/screens/online-pause';

const NONE = { warning: false, left: 0 };
const view = (afk: OnlineView['afk'], rest: Partial<OnlineView> = {}): OnlineView => ({
  side: 0, rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }],
  phase: 'playing', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '',
  afk,
  conn: { phase: 'found', role: 'host', code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null },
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
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : root });
    try {
      let online = view([{ warning: true, left: 15 }, NONE]);
      const ctx = { session: { mode: 'online' }, query: { get online() { return online; } }, actions: { online: {} } } as unknown as UiContext;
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
