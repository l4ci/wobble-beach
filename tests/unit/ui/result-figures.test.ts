import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createResultFigures, figurePlaces } from '../../../src/ui/components/result-figures';
import { drawResultWobble } from '../../../src/render/skins/item-image';
import type { MatchOverview } from '../../../src/ui/context';

vi.mock('../../../src/render/skins/item-image', () => ({ drawResultWobble: vi.fn() }));
vi.mock('../../../src/render/skins/registry', () => ({ skinPartsLoaded: () => true, loadSkinParts: () => Promise.resolve() }));
const draw = vi.mocked(drawResultWobble);
beforeEach(() => { draw.mockClear(); vi.stubGlobal('window', { devicePixelRatio: 1 }); vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '72px', paddingBottom: '12px' })); });
afterEach(() => vi.unstubAllGlobals());

const overview: MatchOverview = {
  participants: [{ name: 'Lena', color: '#ff7a1a', difficulty: null, skin: { id: 'spiky', parts: ['crown'] } }, { name: 'Tom', color: '#2f8cff', difficulty: null, skin: { id: 'bumps', parts: ['cap'] } }],
  maxSets: 1, speedFactor: 1, custom: false, customRules: null, pointPlayed: true,
};
function host() {
  const canvases = [{ dataset: {} as Record<string, string>, offsetHeight: 100 }, { dataset: {} as Record<string, string>, offsetHeight: 60 }];
  const board = { offsetHeight: 360 }, body = { scrollHeight: 250, clientHeight: 250 }, notice = { hidden: true, offsetHeight: 66 }, vars: Record<string, string> = {};
  const nodes: Record<string, unknown> = { '.board': board, '.board-body': body, '.go-notice': notice, '.board-figures': { querySelectorAll: () => canvases } };
  const el = { clientHeight: 800, style: { setProperty: (k: string, v: string) => { vars[k] = v; } }, querySelector: (sel: string) => nodes[sel] };
  return { canvases, board, body, notice, vars, el: el as unknown as HTMLElement };
}

it('places the winner and the loser by the result, and nobody when two players ended early', () => {
  expect(figurePlaces(0)).toEqual(['winner', 'loser']);
  expect(figurePlaces(1)).toEqual(['loser', 'winner']);
  expect(figurePlaces(null)).toEqual(['even', 'even']);
});
it('draws each side in its own look: the winner cheers, the loser is sad', () => {
  const h = host();
  createResultFigures(h.el)(overview, 1, true);
  expect(h.canvases.map(c => c.dataset.place)).toEqual(['loser', 'winner']);
  expect(draw.mock.calls.map(c => [c[1], c[2]])).toEqual([
    [{ skin: { id: 'spiky', parts: ['crown'] }, fill: '#ff7a1a', face: 'lost', side: 0, colorEffects: true }, 100],
    [{ skin: { id: 'bumps', parts: ['cap'] }, fill: '#2f8cff', face: 'cheer', side: 1, colorEffects: true }, 60],
  ]);
});
it('draws again only when the result, a look, Purist mode or the size changes', () => {
  const h = host(), render = createResultFigures(h.el);
  render(overview, 0, true); render(overview, 0, true);
  expect(draw).toHaveBeenCalledTimes(2);
  render(overview, 0, false);
  expect(draw).toHaveBeenCalledTimes(4);
  expect(draw.mock.calls.at(-1)![1].colorEffects).toBe(false);
  h.canvases[0]!.offsetHeight = 66;
  render(overview, 0, false);
  expect(draw).toHaveBeenCalledTimes(6);
});
it('publishes the height the board leaves free, counting what its body scrolls', () => {
  const h = host(), render = createResultFigures(h.el);
  // 800 less 84 of padding, the board's 360 and the room of one notice (2 x 66).
  render(overview, 0, true);
  expect(h.vars['--figure-free']).toBe('224px');
  h.body.scrollHeight = 300;
  render(overview, 0, true);
  expect(h.vars['--figure-free']).toBe('174px');
  h.board.offsetHeight = 716;
  render(overview, 0, true);
  expect(h.vars['--figure-free']).toBe('0px');
});
it('keeps the size while a notice row is open, so the buttons do not move', () => {
  const h = host(), render = createResultFigures(h.el);
  render(overview, 0, true);
  h.notice.hidden = false; h.board.offsetHeight += 66;
  render(overview, 0, true);
  expect(h.vars['--figure-free']).toBe('224px');
});
