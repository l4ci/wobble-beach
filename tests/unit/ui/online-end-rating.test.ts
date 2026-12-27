import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import type { OnlineRating } from '../../../src/config/online-view';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { OnlineEndPorts } from '../../../src/ui/screens/online-end';

// #1424: the end overlay mounts ONE rating element and fills it from the view's rating outcome.
beforeEach(() => setLang('en'));
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

function mount(over: { ranked: boolean; rating?: OnlineRating | null }) {
  const rankedEnded = vi.fn();
  const button = () => ({ hidden: false, disabled: false, textContent: '', addEventListener: vi.fn() });
  const rating = { hidden: true, dataset: {} as Record<string, string>, innerHTML: '' };
  const awards = { replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn() };
  const nodes: Record<string, unknown> = { '#oe-rematch': button(), '#oe-mode': button(), '#oe-leave': button(), '#oe-note': button(), '#oe-newroom': button(), '#oe-friend-row': { hidden: true }, '#oe-friend': { hidden: false, disabled: false, textContent: '', addEventListener() {} }, '#oe-friend-note': { textContent: '' }, '#oe-rating': rating, '.awards': awards };
  const element = { hidden: true, classList: { toggle: vi.fn() }, querySelectorAll: () => [], querySelector: (selector: string) => nodes[selector] };
  stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const online = { rules: { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } }, phase: 'ended' as const, message: '', connectionAlive: true, side: 0, rating: over.rating, conn: { rematch: { mine: false }, error: null, policy: over.ranked ? RANKED : UNRATED } };
  const ctx = fakePorts<OnlineEndPorts>({ session: { mode: 'online', lastAwards: [null, null] }, query: { features: { progression: false }, online }, actions: { online: { rematch: vi.fn() } }, cloud: { account: { ready: true, view: { enabled: true, session: null } }, leaderboard: { rankedEnded }, friendOffer: { publicId: () => null, send: vi.fn() }, friends: { view: () => ({ status: 'off', reply: null }) as unknown as FriendsView } } });
  const screen = mountOnlineEnd(ctx);
  return { screen, rating, online, rankedEnded };
}

describe('the rating row of the online end overlay', () => {
  it('shows old, new and the delta of a ranked match once the outcome is in', () => {
    const m = mount({ ranked: true, rating: { kind: 'rated', before: 1012, after: 1030, provisional: false } });
    m.screen.render();
    expect(m.rating.hidden).toBe(false);
    expect(m.rating.innerHTML).toContain('1012');
    expect(m.rating.innerHTML).toContain('1030');
    expect(m.rating.innerHTML).toContain('+18');
  });

  it('is pending while the outcome is not in, then updates in place', () => {
    const m = mount({ ranked: true, rating: null });
    m.screen.render();
    expect(m.rating.hidden).toBe(false);
    expect(m.rating.innerHTML).toContain('Rating is being checked');
    m.online.rating = { kind: 'rated', before: 1030, after: 1016, provisional: false };
    m.screen.render();
    expect(m.rating.innerHTML).toContain('−14');
    expect(m.rating.innerHTML).toContain('delta neg');
  });

  it('stays hidden in an unranked match, even with an outcome', () => {
    const m = mount({ ranked: false, rating: { kind: 'rated', before: 1012, after: 1030, provisional: false } });
    m.screen.render();
    expect(m.rating.hidden).toBe(true);
    expect(m.rating.innerHTML).toBe('');
  });
});

describe('the end overlay tells the leaderboard service about a ranked result (#2588 AC-9)', () => {
  const rated = { kind: 'rated', before: 1012, after: 1030, provisional: false } as const;
  it('once the rating step of a ranked match is in, and only once however often it renders', () => {
    const m = mount({ ranked: true, rating: null });
    m.screen.render();
    expect(m.rankedEnded).not.toHaveBeenCalled();
    m.online.rating = rated;
    m.screen.render(); m.screen.render(); m.screen.render();
    expect(m.rankedEnded).toHaveBeenCalledTimes(1);
  });
  it('not for an unrated match and not for a ranked match without a rating change', () => {
    const casual = mount({ ranked: false, rating: rated });
    casual.screen.render();
    const noChange = mount({ ranked: true, rating: { kind: 'unrated' } as OnlineRating });
    noChange.screen.render();
    expect(casual.rankedEnded).not.toHaveBeenCalled();
    expect(noChange.rankedEnded).not.toHaveBeenCalled();
  });
  it('again for the next ranked match after the board closed', () => {
    const m = mount({ ranked: true, rating: rated });
    m.screen.render();
    m.online.phase = 'playing' as never;
    m.screen.render();
    m.online.phase = 'ended';
    m.screen.render();
    expect(m.rankedEnded).toHaveBeenCalledTimes(2);
  });
});
