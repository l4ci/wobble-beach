import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createResultFigures, figurePlaces } from '../../../src/ui/components/result-figures';
import { drawResultWobble } from '../../../src/render/skins/item-image';
import type { MatchOverview, MatchScore } from '../../../src/ui/context';

vi.mock('../../../src/render/skins/item-image', () => ({ drawResultWobble: vi.fn(() => Promise.resolve()) }));
const draw = vi.mocked(drawResultWobble);
beforeEach(() => { draw.mockClear(); vi.stubGlobal('window', { devicePixelRatio: 1 }); });
afterEach(() => vi.unstubAllGlobals());

const overview: MatchOverview = {
  participants: [{ name: 'Lena', color: '#ff7a1a', difficulty: null, skin: { id: 'spiky', parts: ['crown'] } }, { name: 'Tom', color: '#2f8cff', difficulty: null, skin: { id: 'bumps', parts: ['cap'] } }],
  maxSets: 1, speedFactor: 1, custom: false, customRules: null, pointPlayed: true,
};
const score = (winner: 0 | 1 | null): MatchScore => ({ sets: [0, 0], setScores: [[15, 9]], stats: { longest: 1, smashes: [0, 0], faults: [0, 0] }, result: { givenUp: winner === null, giver: null, winner } });
function host() {
  const canvases = [{ dataset: {} as Record<string, string>, offsetHeight: 100 }, { dataset: {} as Record<string, string>, offsetHeight: 60 }];
  return { canvases, el: { querySelector: () => ({ querySelectorAll: () => canvases }) } as unknown as HTMLElement };
}

it('places the winner and the loser by the result, and nobody when two players ended early', () => {
  expect(figurePlaces(score(0))).toEqual(['winner', 'loser']);
  expect(figurePlaces(score(1))).toEqual(['loser', 'winner']);
  expect(figurePlaces(score(null))).toEqual(['even', 'even']);
});
it('draws each side in its own look: the winner cheers, the loser is sad', () => {
  const h = host();
  createResultFigures(h.el)(overview, score(1), true);
  expect(h.canvases.map(c => c.dataset.place)).toEqual(['loser', 'winner']);
  expect(draw.mock.calls.map(c => [c[1], c[2]])).toEqual([
    [{ skin: { id: 'spiky', parts: ['crown'] }, fill: '#ff7a1a', face: 'lost', side: 0, colorEffects: true }, 100],
    [{ skin: { id: 'bumps', parts: ['cap'] }, fill: '#2f8cff', face: 'cheer', side: 1, colorEffects: true }, 60],
  ]);
});
it('draws again only when the result, a look, Purist mode or the size changes', () => {
  const h = host(), render = createResultFigures(h.el);
  render(overview, score(0), true); render(overview, score(0), true);
  expect(draw).toHaveBeenCalledTimes(2);
  render(overview, score(0), false);
  expect(draw).toHaveBeenCalledTimes(4);
  expect(draw.mock.calls.at(-1)![1].colorEffects).toBe(false);
  h.canvases[0]!.offsetHeight = 66;
  render(overview, score(0), false);
  expect(draw).toHaveBeenCalledTimes(6);
});
