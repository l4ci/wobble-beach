import { afterEach, expect, it, vi } from 'vitest';
import { mountGameOver, type GameOverPorts } from '../../../src/ui/screens/game-over';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
function mount(phase: string, mode: GameOverPorts['session']['mode']) {
  const d = stubDom();
  const built: { id: string; className: string; click: () => void }[] = [];
  const left: { append(b: { id: string; className: string; click: () => void }): void } = { append: b => { built.push(b); } };
  const foot = { replaceChildren: vi.fn(), append: (b: { id: string; className: string; click: () => void }) => { built.push(b); } };
  const score = { innerHTML: '' }, title = { textContent: '', removeAttribute: vi.fn() };
  const parts: Record<string, unknown> = { '.board-foot': foot, '.go-score': score, '.go-stats': { innerHTML: '' }, '.board > .ptitle > h1': title, '.awards': { replaceChildren: vi.fn() } };
  Object.assign(d.get('gameover'), { querySelector: (sel: string) => parts[sel] ?? null });
  let created = 0;
  vi.stubGlobal('document', { ...(document as object), createElement: () => {
    if (created++ === 0) return left;   // the footer's left group comes first, then one element per button
    const l: Record<string, () => void> = {};
    return { id: '', type: '', textContent: '', className: '', addEventListener: (n: string, f: () => void) => { l[n] = f; }, click: () => l.click!() };
  } });
  const actions = { newRound: vi.fn(), exitToMenu: vi.fn(), showTournament: vi.fn() };
  const ctx: GameOverPorts = { actions, query: { phase, features: { progression: false } as never,
    matchOverview: { participants: [{ name: 'Lena', color: '#f70', difficulty: null }, { name: 'Tom', color: '#28f', difficulty: null }], maxSets: 3, speedFactor: 1, custom: false, customRules: null },
    matchScore: { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] } } },
    session: { mode, lastAwards: [null, null] } };
  const screen = mountGameOver(ctx);
  screen.render();
  return { screen, list: foot, built, actions, score, title };
}

it('stays hidden outside the over phase and builds no buttons', () => {
  const m = mount('play', 'bot');
  expect(m.screen.el.hidden).toBe(true);
  expect(m.list.replaceChildren).not.toHaveBeenCalled();
});
it('in the over phase offers new round and exit, each wired to its action', () => {
  const m = mount('over', 'bot');
  expect(m.screen.el.hidden).toBe(false);
  expect(m.built.map(b => b.id)).toEqual(['go-new', 'go-exit']);
  expect(m.built.map(b => b.className)).toEqual(['primary big', '']);
  expect(m.title.textContent).toBe('Lena gewinnt!');
  expect(m.score.innerHTML).toContain('2 : 1');
  m.built[0]!.click();
  expect(m.actions.newRound).toHaveBeenCalledTimes(1);
  m.built[1]!.click();
  expect(m.actions.exitToMenu).toHaveBeenCalledTimes(1);
  expect(m.actions.showTournament).not.toHaveBeenCalled();
});
it('in a tournament only the plan button shows and it opens the tournament', () => {
  const m = mount('over', 'tournament');
  expect(m.built.map(b => b.id)).toEqual(['go-plan']);
  m.built[0]!.click();
  expect(m.actions.showTournament).toHaveBeenCalledTimes(1);
  expect(m.actions.newRound).not.toHaveBeenCalled(); expect(m.actions.exitToMenu).not.toHaveBeenCalled();
});
