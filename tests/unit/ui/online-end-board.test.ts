import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiContext } from '../../../src/ui/context';
import type { OnlineView } from '../../../src/config/online-view';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { endModel, mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { setLang } from '../../../src/i18n';

// #1624 (#1204 T11): the online end is a board; its ribbon names the result: win, loss or no result.
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

const view = (rest: Partial<OnlineView> = {}, conn: Partial<OnlineView['conn']> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'ended', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'found', role: 'host', code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0, ...conn },
  ...rest,
});

describe('endModel: the result in the ribbon', () => {
  const result = (v: OnlineView, court: 0 | 1 | null = null) => endModel('online', v, undefined, false, court).result;

  it('a match played out on the court: the side with more sets is ours or not', () => {
    expect(result(view({ endReason: 'over' }), 0)).toBe('win');
    expect(result(view({ endReason: 'over' }), 1)).toBe('loss');
    expect(result(view({ side: 1, endReason: 'over' }), 1)).toBe('win');
  });

  // Review of #1652: the simulation reaches `over` before the checkpoint is verified; a desync or a lost link in that window ends
  // the session with another reason and drops the held result, so nothing is recorded or rated. The court winner does not count.
  it('a court result that never settled counts for nobody: desync, P2P disconnect, abandon', () => {
    for (const endReason of ['desync', 'disconnected', 'abandoned'] as const) expect(result(view({ endReason }), 0), endReason).toBe('void');
  });

  it('a departure, an agreed AFK end or a pause forfeit name their own winner', () => {
    const score = { sets: [0, 0] as const, score: [3, 7] as const };
    expect(result(view({ departureEnd: { winner: 0, ...score } }))).toBe('win');
    expect(result(view({ departureEnd: { winner: 1, ...score } }))).toBe('loss');
    expect(result(view({ afkEnd: { kind: 'scored', winner: 1, basis: 'points', ...score } }))).toBe('loss');
    expect(result(view({ forfeitWinner: 0 }))).toBe('win');
    expect(result(view({ side: 1, forfeitWinner: 0 }))).toBe('loss');
  });

  it('an end without a result: unscored AFK, a lost link, a scoreless abort', () => {
    expect(result(view({ afkEnd: { kind: 'unscored', reason: 'untouched' } }))).toBe('void');
    expect(result(view({ connectionAlive: false }, { error: 'closed' }))).toBe('void');
    expect(result(view({ message: 'Vor dem ersten Punkt zu lange unterbrochen.' }))).toBe('void');
  });

  it('names the result in the ribbon text', () => {
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).title).toBe('Sieg!');
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 1).title).toBe('Niederlage');
    expect(endModel('online', view()).title).toBe('Ungewertet');
    try { setLang('en'); expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).title).toBe('Victory!'); } finally { setLang('de'); }
  });
});

function mount(online: OnlineView, phase: string, sets: [number, number]) {
  const node = () => ({ hidden: true, disabled: false, textContent: '', innerHTML: '', dataset: {} as Record<string, string>, classList: { toggle: vi.fn() }, addEventListener: vi.fn(), removeAttribute: vi.fn(), replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn() });
  const nodes: Record<string, ReturnType<typeof node>> = {};
  const element = { hidden: true, classList: { toggle: vi.fn(), contains: () => false }, querySelectorAll: () => [], querySelector: (selector: string) => (nodes[selector] ??= node()) };
  vi.stubGlobal('document', { activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const score = { sets, setScores: [[15, 11]], stats: { longest: 4, smashes: [1, 0], faults: [0, 2] } };
  const ctx = { session: { mode: 'online', lastAwards: [null, null] }, query: { features: { progression: false }, online, phase, matchScore: score }, actions: { online: { rematch: vi.fn() } } } as unknown as UiContext;
  const screen = mountOnlineEnd(ctx);
  return { screen, title: () => nodes['.board > .ptitle > h1']?.textContent, node: (selector: string) => element.querySelector(selector) };
}

describe('the online end board', () => {
  it('a won ranked match reads Sieg! in the ribbon', () => {
    const m = mount(view({ endReason: 'over' }, { policy: RANKED }), 'over', [1, 0]);
    m.screen.render();
    expect(m.title()).toBe('Sieg!');
  });

  it('a lost match reads Niederlage, an abort Ungewertet', () => {
    const lost = mount(view({ endReason: 'over' }), 'over', [0, 1]);
    lost.screen.render();
    expect(lost.title()).toBe('Niederlage');
    const aborted = mount(view({ connectionAlive: false }, { error: 'closed' }), 'play', [1, 0]);
    aborted.screen.render();
    expect(aborted.title()).toBe('Ungewertet');
  });

  it('a desync after the simulation reached over reads Ungewertet and shows no set score', () => {
    const m = mount(view({ endReason: 'desync', message: 'Die Spielstände weichen ab (Tick 900). Das Match wurde beendet.' }, { policy: RANKED }), 'over', [1, 0]);
    m.screen.render();
    expect(m.title()).toBe('Ungewertet');
    expect(m.node('.go-score').hidden).toBe(true);
  });
});
