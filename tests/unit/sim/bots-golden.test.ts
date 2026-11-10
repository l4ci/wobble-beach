import { describe, expect, it } from 'vitest';
import { loadGolden } from './helpers';
import { playBotsRun, type BotsRun } from './support/bot-golden';

// Recorded from this sim (#770), see support/bot-golden.ts. The run is a plain match start plus 3000 idle-input ticks.
describe('bots-vs-bots golden', () => {
  const g = loadGolden<BotsRun>('bots-vs-bots.json');
  it('replays a seeded bots-vs-bots run tick by tick (state, RNG draws)', () => {
    const run = playBotsRun(g.seed, g.ticks.length);
    expect(run.config).toEqual(g.config);
    expect(run.init).toEqual(g.init);
    run.ticks.forEach((got, i) => expect(got, `tick ${i + 1}`).toEqual(g.ticks[i]));
    expect(run.full).toEqual(g.full);
  });
  it('scores for both sides and spends time in the point phase', () => {
    const wins: [number, number] = [0, 0];
    g.ticks.forEach((t, i) => {
      const prev = i ? g.ticks[i - 1]!.score : g.init.score;
      if (t.score[0] > prev[0]) wins[0]++;
      if (t.score[1] > prev[1]) wins[1]++;
    });
    expect(wins[0]).toBeGreaterThan(0);
    expect(wins[1]).toBeGreaterThan(0);
    expect(g.ticks.some(t => t.state === 'point')).toBe(true);
  });
});
