import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OnlineView } from '../../../src/config/online-view';
import { BRACKET, RANKED, UNRATED } from '../../../src/config/match-policy';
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

// #2892: the end of a tournament match has one way on, back to the bracket.
describe('endModel: a match of a tournament between devices', () => {
  it('offers the way to the bracket and neither a rematch nor a new room', () => {
    for (const end of [{ endReason: 'over' }, {}] as Partial<OnlineView>[]) {
      expect(endModel('online', view(end, { policy: BRACKET }), undefined, false, 0)).toMatchObject({ rematchLabel: 'Zum Turnier', rematchDisabled: false, newRoom: false, rankedAgain: false, toBracket: true });
    }
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).toBracket).toBeFalsy();
  });
});

// #2809: the figures on the board follow the result that counts, not the painted score.
describe('endModel: the winner the figures show', () => {
  it('is the counted winner by side, and nobody when nothing counts', () => {
    expect(endModel('online', view({ endReason: 'over' }), undefined, false, 0).winner).toBe(0);
    expect(endModel('online', view({ side: 1, endReason: 'over' }), undefined, false, 0).winner).toBe(0);
    expect(endModel('online', view({ endReason: 'gaveUp', departureEnd: { winner: 1, sets: [0, 0], score: [3, 1] } }), undefined, false, null).winner).toBe(1);
    expect(endModel('online', view({ endReason: 'disconnected' }), undefined, false, 0).winner).toBeNull();
  });
});

function mount(online: OnlineView, phase: string, sets: [number, number]) {
  const node = () => ({ querySelectorAll: () => [], hidden: true, disabled: false, textContent: '', innerHTML: '', dataset: {} as Record<string, string>, classList: { toggle: vi.fn() }, addEventListener: vi.fn(), removeAttribute: vi.fn(), replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn(), offsetTop: 0, offsetHeight: 0, offsetParent: null });
  const nodes: Record<string, ReturnType<typeof node>> = {};
  const element = { hidden: true, classList: { toggle: vi.fn(), contains: () => false }, querySelectorAll: () => [], querySelector: (selector: string) => (nodes[selector] ??= node()) };
  stubDocument({ activeElement: null, addEventListener() {}, documentElement: { style: { setProperty: vi.fn(), removeProperty: vi.fn() } }, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const score = { sets, setScores: [[15, 11]], stats: { longest: 4, smashes: [1, 0], faults: [0, 2] }, result: { givenUp: false, giver: null, winner: (sets[1]! > sets[0]! ? 1 : 0) as 0 | 1 } };
  const ctx = fakePorts<OnlineEndPorts>({ session: { mode: 'online', lastAwards: [null, null] }, query: { features: { progression: false }, online, phase, matchScore: score, matchOverview: { maxSets: 3 } }, actions: { online: { rematch: vi.fn() } } });
  const screen = mountOnlineEnd(ctx);
  return { screen, title: () => nodes['.board > .ptitle > h1']?.textContent, node: (selector: string) => element.querySelector(selector) };
}

// #2412: a give-up reads differently from a lost link and from a leave; the link stays, so an unranked match can ask for a rematch.
describe('endModel: give up', () => {
  const dep = (winner: 0 | 1, sets: [number, number] = [0, 0], score: [number, number] = [1, 3]) => ({ winner, sets, score });
  const model = (rest: Partial<OnlineView>, conn: Partial<OnlineView['conn']> = {}) => endModel('online', view({ connectionAlive: true, ...rest }, conn));
  it('the leaver reads the loss and the score line, and may ask for a rematch', () => {
    const m = model({ endReason: 'gaveUp', departureEnd: dep(1) });
    expect(m).toMatchObject({ result: 'loss', title: 'Niederlage', rematchDisabled: false, newRoom: false });
    expect(m.note).toBe('Du hast aufgegeben: Niederlage gewertet Sätze 0:0 · Spielstand 1:3');
  });
  it('the staying player reads that the opponent gave up, not that the link was lost', () => {
    const m = model({ endReason: 'peerGaveUp', departureEnd: dep(0) });
    expect(m).toMatchObject({ result: 'win', title: 'Sieg!', rematchDisabled: false });
    expect(m.note).toBe('Gegner hat aufgegeben: Sieg gewertet Sätze 0:0 · Spielstand 1:3');
    expect(m.note).not.toBe(model({ endReason: 'disconnected', departureEnd: dep(0) }).note);
    expect(m.note).not.toBe(model({ endReason: 'left', departureEnd: dep(0) }).note);
  });
  it('a set break counts as played: the finished set is in the sets', () => {
    expect(model({ endReason: 'gaveUp', departureEnd: dep(1, [1, 0], [0, 0]) }).note).toContain('Niederlage gewertet');
  });
  it('before the first point nothing is paid and nothing counts, with no score line', () => {
    expect(model({ endReason: 'gaveUp', departureEnd: null })).toMatchObject({ result: 'void', title: 'Ungewertet', note: 'Du hast aufgegeben: keine Belohnung' });
    expect(model({ endReason: 'peerGaveUp', departureEnd: null })).toMatchObject({ result: 'void', note: 'Gegner hat aufgegeben: zählt nicht' });
    expect(model({ endReason: 'gaveUp', departureEnd: dep(1, [0, 0], [0, 0]) }).note).toBe('Du hast aufgegeben: keine Belohnung');   // ranked 0:0: a loss on the server, but nothing played
    expect(model({ endReason: 'peerGaveUp', departureEnd: dep(0, [0, 0], [0, 0]) })).toMatchObject({ result: 'win', note: expect.stringContaining('Sieg gewertet') });
  });
  it('each side can ask for the rematch; the ask turns into Waiting', () => {
    for (const endReason of ['gaveUp', 'peerGaveUp'] as const) {
      const departureEnd = dep(endReason === 'gaveUp' ? 1 : 0);
      expect(model({ endReason, departureEnd }, { rematch: { mine: true } })).toMatchObject({ rematchLabel: 'Warte auf Gegner …', rematchDisabled: true, newRoom: false });
    }
  });
  it('a ranked match offers no rematch after a give-up, as before', () => {
    for (const endReason of ['gaveUp', 'peerGaveUp'] as const) {
      const m = model({ endReason, departureEnd: dep(endReason === 'gaveUp' ? 1 : 0) }, { policy: RANKED });
      expect(m).toMatchObject({ rematchDisabled: true, rankedAgain: false });
      expect(m.note).toContain('Ranked');
    }
  });
});

describe('the online end board', () => {
  it('repeats the score and stats only for the court result, respecting winner-source priority', () => {
    const scored = { winner: 1 as const, sets: [0, 0] as const, score: [3, 7] as const };
    const online = view({ endReason: 'over' });
    const m = mount(online, 'over', [1, 0]);
    m.screen.render();
    expect(m.node('.go-score').hidden).toBe(false);
      expect(m.node('.go-facts').hidden).toBe(false);
      expect(m.node('.go-stats').innerHTML).not.toBe('');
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
      expect(m.node('.go-facts').hidden).toBe(true);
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
