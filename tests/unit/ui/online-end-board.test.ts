import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OnlineView } from '../../../src/config/online-view';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { endModel, mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { setLang } from '../../../src/i18n';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { OnlineEndPorts } from '../../../src/ui/screens/online-end';

// #1624 (#1204 T11): the online end is a board; its ribbon names the result: win, loss or no result.
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

const view = (rest: Partial<OnlineView> = {}, conn: Partial<OnlineView['conn']> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'ended', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'found', role: 'host', code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0, ...conn },
  ...rest,
});

describe('endModel: the result in the ribbon', () => {
  it('names the result in the ribbon text', () => {
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).title).toBe('Sieg!');
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 1).title).toBe('Niederlage');
    expect(endModel('online', view()).title).toBe('Ungewertet');
    try { setLang('en'); expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).title).toBe('Victory!'); } finally { setLang('de'); }
  });
});

function mount(online: OnlineView, phase: string, sets: [number, number]) {
  const node = () => ({ hidden: true, disabled: false, textContent: '', innerHTML: '', dataset: {} as Record<string, string>, classList: { toggle: vi.fn() }, addEventListener: vi.fn(), removeAttribute: vi.fn(), replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn(), offsetTop: 0, offsetHeight: 0, offsetParent: null });
  const nodes: Record<string, ReturnType<typeof node>> = {};
  const element = { hidden: true, classList: { toggle: vi.fn(), contains: () => false }, querySelectorAll: () => [], querySelector: (selector: string) => (nodes[selector] ??= node()) };
  stubDocument({ activeElement: null, addEventListener() {}, documentElement: { style: { setProperty: vi.fn(), removeProperty: vi.fn() } }, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const score = { sets, setScores: [[15, 11]], stats: { longest: 4, smashes: [1, 0], faults: [0, 2] }, result: { givenUp: false, giver: null, winner: (sets[1]! > sets[0]! ? 1 : 0) as 0 | 1 } };
  const ctx = fakePorts<OnlineEndPorts>({ session: { mode: 'online', lastAwards: [null, null] }, query: { features: { progression: false }, online, phase, matchScore: score, matchOverview: { maxSets: 3 } }, actions: { online: { rematch: vi.fn() } } });
  const screen = mountOnlineEnd(ctx);
  return { screen, title: () => nodes['.board > .ptitle > h1']?.textContent, node: (selector: string) => element.querySelector(selector) };
}

describe('the online end board', () => {
  it('repeats the score and stats only for the court result, respecting winner-source priority', () => {
    const scored = { winner: 1 as const, sets: [0, 0] as const, score: [3, 7] as const };
    const online = view({ endReason: 'over' });
    const m = mount(online, 'over', [1, 0]);
    m.screen.render();
    expect(m.node('.go-score').hidden).toBe(false);
    expect(m.node('.go-stats').hidden).toBe(false);
    expect(m.node('.go-score').innerHTML).toContain('1 : 0');
    for (const end of [
      { forfeitWinner: 1 as const },
      { afkEnd: { kind: 'unscored' as const, reason: 'untouched' as const } },
      { afkEnd: { kind: 'scored' as const, basis: 'points' as const, ...scored } },
      { departureEnd: { ...scored, winner: 0 as const } },
    ]) {
      Object.assign(online, end);
      m.screen.render();
      expect(m.title()).toBe(end.departureEnd ? 'Sieg!' : end.afkEnd?.kind === 'unscored' ? 'Ungewertet' : 'Niederlage');
      expect(m.node('.go-score').hidden).toBe(true);
      expect(m.node('.go-stats').hidden).toBe(true);
    }
  });

  it('a won ranked match reads Sieg! in the ribbon', () => {
    const m = mount(view({ endReason: 'over' }, { policy: RANKED }), 'over', [1, 0]);
    m.screen.render();
    expect(m.title()).toBe('Sieg!');
  });

  it('a lost match reads "Niederlage", an abort "Ungewertet"', () => {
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
