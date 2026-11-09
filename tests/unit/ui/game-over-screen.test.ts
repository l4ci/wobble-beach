import { afterEach, expect, it, vi } from 'vitest';
import { mountGameOver, type GameOverPorts } from '../../../src/ui/screens/game-over';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
function mount(phase: string, mode: GameOverPorts['session']['mode']) {
  const d = stubDom();
  const built: { id: string; click: () => void }[] = [];
  const list = { replaceChildren: vi.fn(), append: (b: { id: string; click: () => void }) => { built.push(b); } };
  Object.assign(d.get('gameover'), { querySelector: () => list });
  vi.stubGlobal('document', { ...(document as object), createElement: () => {
    const l: Record<string, () => void> = {};
    return { id: '', textContent: '', className: '', addEventListener: (n: string, f: () => void) => { l[n] = f; }, click: () => l.click!() };
  } });
  const actions = { newRound: vi.fn(), exitToMenu: vi.fn(), showTournament: vi.fn() };
  const ctx: GameOverPorts = { actions, query: { phase, features: { progression: false } as never },
    session: { mode, lastAwards: [null, null] } };
  const screen = mountGameOver(ctx);
  screen.render();
  return { screen, list, built, actions };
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
