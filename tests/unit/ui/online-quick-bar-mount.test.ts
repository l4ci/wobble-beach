import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { mountOnlineQuickBar, type OnlineQuickBarPorts } from '../../../src/ui/screens/online-quick-bar';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));

const found: OnlineView = {
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'XX', level: null }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'waiting', role: 'host', code: 'K7QD', error: null, pairType: null, rematch: { mine: false }, quick: true, alternatives: true, background: true, acceptLeft: 12, policy: UNRATED, searchSince: 0 },
};

/** Only the members `OnlineQuickBarPorts` declares. */
function ports(mode: string) {
  const start = vi.fn(), leave = vi.fn();
  const ctx = { actions: { online: { start, leave } }, query: { online: found }, session: { mode } } as unknown as OnlineQuickBarPorts;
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
});
