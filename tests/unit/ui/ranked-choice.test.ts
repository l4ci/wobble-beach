import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LeaderboardMe } from '@wobble/shared/protocol';
import { RANKED } from '../../../src/config/match-policy';
import { QUICK_RULES, speedFactor, targetScore } from '../../../src/config/rules';
import type { OnlineView } from '../../../src/config/online-view';
import { t } from '../../../src/i18n';
import { ratingRowModel } from '../../../src/ui/components/rating-change';
import { mountRankedChoice, rankedRuleLines, type RankedChoicePorts } from '../../../src/ui/screens/ranked-choice';
import { endModel } from '../../../src/ui/screens/online-end';
import { ratingLine, statusModel } from '../../../src/ui/screens/online-status';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import { FakeDoc, playScreen, SIGNED_IN } from './play-screen-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/render/mode-scenes', () => ({ drawModeScene: async () => {} }));
afterEach(() => { vi.unstubAllGlobals(); });

const UNRATED_ME: LeaderboardMe = { state: 'unrated' };
const place = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Ada', country: 'DE', rating: 1031, games: 4, provisional: true, you: true } });
const conn = (over: Partial<OnlineView['conn']>, rest: Partial<OnlineView> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: structuredClone(QUICK_RULES), cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }],
  phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '',
  afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false }, quick: true, alternatives: false, background: false, acceptLeft: null, policy: RANKED, searchSince: 0, ...over }, ...rest,
});

describe('2926 the Ranked tile', () => {
  it('starts the search at once while the server has one ranked mode', () => {
    const p = playScreen(SIGNED_IN, { board: { me: place(3) } });
    p.$('oc-ranked').click();
    expect(p.ranked).toHaveBeenCalledExactlyOnceWith();
    expect(p.open).toHaveBeenCalledExactlyOnceWith('play');
    expect(p.openRankedChoice).not.toHaveBeenCalled();
  });
  it('starts the search at once before the first reply, too: the service asks for the choice then', () => {
    const p = playScreen();
    p.$('oc-ranked').click();
    expect(p.ranked).toHaveBeenCalledOnce();
    expect(p.openRankedChoice).not.toHaveBeenCalled();
  });
  it.each([undefined, 'classic', 'turbo'] as const)('opens the choice while the server has both, whatever was played last (%s): no search starts', lastMode => {
    const p = playScreen(SIGNED_IN, { board: { me: place(3), modes: { classic: place(3), turbo: UNRATED_ME } }, ...(lastMode ? { lastMode } : {}) });
    p.$('oc-ranked').click();
    expect(p.openRankedChoice).toHaveBeenCalledOnce();
    expect(p.ranked).not.toHaveBeenCalled();
    p.popTo('m-sub');
    expect(p.doc.activeElement).toBe(p.$('oc-ranked'));
  });
});

describe('2926 the choice board', () => {
  function board(last: 'classic' | 'turbo' | null, modes = { classic: place(3), turbo: place(5) }) {
    const doc = new FakeDoc();
    stubDocument(doc);
    const root = doc.createElement('div'); root.id = 'cardwrap'; doc.index(root);
    root.innerHTML = '<h2 id="m-title"></h2>';
    const ranked = vi.fn(), open = vi.fn(), to = vi.fn();
    const screen = mountRankedChoice(root as unknown as HTMLElement, fakePorts<RankedChoicePorts>({
      router: { show: vi.fn() }, home: { to }, actions: { online: { ranked } }, screens: { onlineStatus: { open } }, session: { profile: { id: 'p1' } },
      cloud: { leaderboard: { view: () => ({ status: 'ready', reply: { top: [], asOf: 0, regional: [], me: modes.classic, activeDays: 30, mode: 'classic', modes } }), lastMode: () => last }, board: { view: () => ({ status: 'ready', visibility: 'public', saving: false, countryChangeAt: null, boardProfileId: 'p1' }) } },
    }));
    screen.render();
    const text = (mode: string, part: string) => { const n = doc.getElementById(`rk-${mode}`)!.querySelector(part)!; return n.hidden ? null : n.textContent; };
    return { doc, ranked, open, to, text };
  }

  it('says the rules of both modes with the values of the one rule table', () => {
    const percent = Math.round((speedFactor({ ...QUICK_RULES, turbo: true }) - 1) * 100);
    expect(rankedRuleLines('classic')).toEqual([t('screens.ranked.normal'), t('screens.ranked.points', { points: targetScore(false) })]);
    expect(rankedRuleLines('turbo')).toEqual([t('screens.ranked.faster', { percent }), t('screens.ranked.points', { points: targetScore(true) })]);
    expect(rankedRuleLines('turbo').join(' ')).toBe('25 % schneller bis 10 Punkte');
  });
  it.each(['classic', 'turbo'] as const)('one tap on %s starts the search in it and shows it', mode => {
    const b = board(null);
    b.doc.getElementById(`rk-${mode}`)!.click();
    expect(b.ranked).toHaveBeenCalledExactlyOnceWith(mode);
    expect(b.open).toHaveBeenCalledExactlyOnceWith('play');
  });
  it.each([[null, null, null], ['classic', 'last', null], ['turbo', null, 'last']] as const)('marks the mode played last (%s) and starts nothing', (last, classic, turbo) => {
    const b = board(last);
    expect([b.text('classic', '.rk-last') !== null, b.text('turbo', '.rk-last') !== null]).toEqual([classic !== null, turbo !== null]);
    expect(b.ranked).not.toHaveBeenCalled();
  });
  it('shows the place of each mode on its own tile, none without a rank', () => {
    const both = board(null);
    expect([both.text('classic', '.rk-rank'), both.text('turbo', '.rk-rank')]).toEqual([t('screens.profile.rank', { rank: 3 }), t('screens.profile.rank', { rank: 5 })]);
    const one = board(null, { classic: UNRATED_ME, turbo: place(5) });
    expect([one.text('classic', '.rk-rank'), one.text('turbo', '.rk-rank')]).toEqual([null, t('screens.profile.rank', { rank: 5 })]);
  });
  it('closes to the play screen', () => {
    const b = board(null);
    b.doc.getElementById('rk-back')!.click();
    expect(b.to).toHaveBeenCalledExactlyOnceWith('m-sub');
  });
});

describe('2926 search and result name the mode', () => {
  const rated = { kind: 'rated', before: 1012, after: 1031, provisional: false } as const;
  it.each([['classic', 'Suche Gegner für Ranked Classic …'], ['turbo', 'Suche Gegner für Ranked Turbo …'], [null, 'Suche einen Ranked-Gegner …']] as const)('the search in %s', (rankedMode, title) => {
    expect(statusModel(conn({ phase: 'waiting', rankedMode }), true, 4000)).toMatchObject({ title, detail: '0:04' });
  });
  it('a found match names the mode, and none on a server with one', () => {
    const found = (rankedMode: 'classic' | 'turbo' | null) => statusModel(conn({ phase: 'found', role: 'host', rankedMode }), true).detail;
    expect([found('classic'), found('turbo'), found(null)]).toEqual(['Ranked Classic', 'Ranked Turbo', '']);
  });
  it('the rating under it', () => {
    expect(ratingLine({ state: 'rated', rating: 1031, provisional: false }, 'turbo')).toBe('Deine Turbo-Wertung: 1031');
    expect(ratingLine({ state: 'unrated' }, 'classic')).toBe('Noch keine Classic-Wertung');
    expect(ratingLine({ state: 'rated', rating: 1031, provisional: false })).toBe(t('online.rating.rated', { rating: '1031' }));
    expect(ratingLine({ state: 'error' }, 'turbo')).toBeNull();
  });
  it('a server without Turbo: says so and offers Classic, no search by itself', () => {
    const m = statusModel(conn({ phase: 'failed', error: 'ranked-turbo', rankedMode: 'turbo' }), true);
    expect(m).toMatchObject({ title: t('online.err.ranked-turbo'), canClassicInstead: true, canRetry: false, canQuickInstead: false });
    expect(statusModel(conn({ phase: 'failed', error: 'ranked' }), true).canClassicInstead).toBe(false);
  });
  it('the rating change and the button for another match', () => {
    expect(ratingRowModel(true, rated, 'turbo')).toMatchObject({ label: 'Turbo-Wertung', before: '1012', after: '1031' });
    expect(ratingRowModel(true, rated)).toMatchObject({ label: t('online.rating.label') });
    const again = (rankedMode: 'classic' | 'turbo' | null) => endModel('online', conn({ rankedMode }, { phase: 'ended' }), undefined, true).rematchLabel;
    expect([again('turbo'), again('classic'), again(null)]).toEqual(['Nochmal Turbo', 'Nochmal Classic', 'Nochmal Ranked']);
  });
});
