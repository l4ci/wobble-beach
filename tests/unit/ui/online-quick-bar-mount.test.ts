import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { CORNER_MIN_WIDTH, mountOnlineQuickBar, quickBarDock, type OnlineQuickBarPorts, type ScoreBox } from '../../../src/ui/screens/online-quick-bar';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));

const found: OnlineView = {
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'XX', level: null }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'waiting', role: 'host', code: 'K7QD', error: null, pairType: null, rematch: { mine: false }, quick: true, alternatives: true, background: true, acceptLeft: 12, policy: UNRATED, searchSince: 0 },
};

/** Only the members `OnlineQuickBarPorts` declares. */
function ports(mode: string, scoreBox?: () => ScoreBox | null) {
  const start = vi.fn(), leave = vi.fn();
  const ctx = { actions: { online: { start, leave } }, query: { online: found }, session: { mode }, scoreBox } as unknown as OnlineQuickBarPorts;
  return { ctx, start, leave };
}

afterEach(() => vi.unstubAllGlobals());

describe('online quick bar mount', () => {
  it('mounts with its text and both buttons, hidden until a background search renders', () => {
    const d = fakeDom(), p = ports('bot');
    const bar = mountOnlineQuickBar(p.ctx);
    expect(bar.def).toEqual({ id: 'online-quick-bar', group: 'overlay' });
    expect(d.get('oq-text')).toBeDefined();
    bar.render();
    expect(bar.el.hidden).toBe(false);
    expect(d.get('oq-text').textContent).toContain('Ben');
    expect(d.get('oq-play').hidden).toBe(false);
  });
  it('stays hidden in the online match itself', () => {
    const d = fakeDom(), p = ports('online');
    const bar = mountOnlineQuickBar(p.ctx);
    bar.el.hidden = false;
    bar.render();
    expect(bar.el.hidden).toBe(true);
    expect(d.get('oq-text').textContent).toBe('');
  });
  it('Play starts and Cancel leaves through the online actions', () => {
    const d = fakeDom(), p = ports('bot');
    mountOnlineQuickBar(p.ctx);
    d.get('oq-play').fire('click');
    d.get('oq-cancel').fire('click');
    expect(p.start).toHaveBeenCalledOnce();
    expect(p.leave).toHaveBeenCalledOnce();
  });
  it('docks beside the score of a match, under it where the corner is too narrow, and keeps its menu place without a match (#1719)', () => {
    let score: ScoreBox | null = { left: 337, right: 507, top: 24, bottom: 96 };
    const d = fakeDom(), bar = mountOnlineQuickBar(ports('bot', () => score).ctx);
    const el = bar.el as unknown as { dataset: Record<string, string>; style: Record<string, string> };
    bar.render();
    expect(el.dataset.dock).toBe('corner');
    expect(el.style['--oq-score-left']).toBe('337px');
    score = { left: 72, right: 248, top: 30, bottom: 111 };
    bar.render();
    expect(el.dataset.dock).toBe('below');
    expect(el.style['--oq-score-bottom']).toBe('111px');
    score = null;
    bar.render();
    expect(el.dataset.dock).toBeUndefined();
    expect(d.get('oq-text').textContent).toContain('Ben');
  });
});

describe('quickBarDock', () => {
  const at = (left: number): ScoreBox => ({ left, right: left + 100, top: 0, bottom: 90 });
  it('needs the corner width plus the edge and the gap beside the score', () => {
    expect(quickBarDock(null)).toBeNull();
    expect(quickBarDock(at(12 + 8 + CORNER_MIN_WIDTH))).toBe('corner');
    expect(quickBarDock(at(12 + 8 + CORNER_MIN_WIDTH - 1))).toBe('below');
  });
});
