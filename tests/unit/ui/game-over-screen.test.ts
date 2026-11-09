import { afterEach, expect, it, vi } from 'vitest';
import { mountGameOver, type GameOverPorts } from '../../../src/ui/screens/game-over';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
it('stays hidden outside the over phase and builds no buttons', () => {
  const d = stubDom();
  const list = { replaceChildren: vi.fn(), append: vi.fn() };
  Object.assign(d.get('gameover'), { querySelector: () => list });
  const ctx = { actions: { newRound: vi.fn(), exitToMenu: vi.fn(), showTournament: vi.fn() }, query: { phase: 'play', features: { progression: false } },
    session: { mode: 'bot', lastAwards: [null, null] } } as unknown as GameOverPorts;
  const screen = mountGameOver(ctx);
  screen.render();
  expect(screen.el.hidden).toBe(true);
  expect(list.replaceChildren).not.toHaveBeenCalled();
});
