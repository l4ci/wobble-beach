import { describe, expect, it } from 'vitest';
import { loadGolden } from './helpers';
import { runBotCase, type BotCase } from './support/bot-golden';

// Recorded from this sim (#770), see support/bot-golden.ts.
describe('bot-control golden', () => {
  const cases = loadGolden<BotCase[]>('bot-control.json');
  it.each(cases.map((c, n) => [n, c] as const))('case %i', (_n, c) => {
    expect(runBotCase(c)).toEqual({ out: c.out, consumed: c.consumed, botsAfter: c.botsAfter });
  });
  it('covers the wiggle, the cheer and the sulk', () => {
    const phase = (p: string) => cases.filter(c => c.state.gameState === p);
    expect(cases.filter(c => c.consumed >= 3).length).toBeGreaterThan(10);   // idle rolls draw three values
    expect(phase('point').length).toBeGreaterThan(0);
    expect(cases.some(c => c.state.gameState === 'point' && c.state.server === c.idx)).toBe(true);
    expect(cases.some(c => c.state.gameState === 'point' && c.state.server !== c.idx)).toBe(true);
    expect(cases.some(c => c.out.jump && c.state.gameState === 'point')).toBe(true);
    expect(cases.some(c => c.out.jump && c.state.gameState !== 'point')).toBe(true);
    expect(cases.every(c => c.out.speed <= 1)).toBe(true);
  });
});
