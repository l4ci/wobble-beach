import { expect, test } from '@playwright/test';
import { runTeamProfile, type Seats, type TeamNet } from './team-rollback-profile';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const LINE_UPS: [string, Seats][] = [['on one side', [0, 2]], ['on the right side, swapped', [3, 1]], ['on opposite sides', [0, 1]], ['at the net, opposite', [3, 2]]];

test('two against two between two devices is one match in every engine, also with lost packets and corrections (#3000)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(HARNESS);
  for (const [name, seats] of LINE_UPS) for (const net of ['steady', 'loss', 'jitter'] as TeamNet[]) {
    const why = `${name}, ${net}`, node = runTeamProfile(seats, net), here = await page.evaluate(([seats, net]) => window.__wbTeam(seats, net), [seats, net] as const);
    expect(here.checks[0], why).toHaveLength(80);
    expect(here.checks[0], `${why}: host and guest at every checkpoint`).toEqual(here.checks[1]);
    expect(here.checks, `${why}: this engine and Node`).toEqual(node.checks);
    expect(here.states, why).not.toContain('desync'); expect(here.replays, `${why}: the input log plays the same`).toEqual([true, true]);
    if (net !== 'steady') for (const n of here.corrections) expect(n, `${why}: guesses were corrected`).toBeGreaterThan(10);
    if ((seats[0] & 1) === (seats[1] & 1)) for (const s of here.steps) expect(s.mate.length, `${why}: one stood on the other`).toBeGreaterThan(50);
    // A tick of plain movement is at most 11 px. Without the longer blend of four wobbles, a correction moved one by up to 68 px at once.
    for (const s of here.steps) for (const n of [...s.mate, ...s.own]) expect(n, `${why}: no wobble jumps in the picture`).toBeLessThan(20);
  }
});
