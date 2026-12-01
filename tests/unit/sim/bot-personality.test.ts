import { describe, expect, it } from 'vitest';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { NET_X } from '../../../src/config/constants';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig } from '../../../src/sim/types';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
/** A flight over the net that peaks above this y (the top edge of the court is 0, the net top 318) counts as a lob. */
const LOB_Y = -50;

function botsConfig(level: number, personality: [BotPersonalityId, BotPersonalityId]): MatchConfig {
  return { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level }), personality };
}

interface Style { flights: number; lobShare: number; pointShare: number }

/** Bot vs bot: side 0 classic, side 1 `p`. Of side 1's touches that send the ball over the net, the share that peaks above LOB_Y; and side 1's share of the points. */
function styleOf(p: BotPersonalityId, level: number, seeds: number, ticks = 4000): Style {
  let flights = 0, lobs = 0;
  const points = [0, 0];
  for (let seed = 1; seed <= seeds; seed++) {
    const cfg = botsConfig(level, ['classic', p]), rng = seededRng(seed);
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    let apex: number | null = null, over = false;   // highest point (lowest y) since side 1's last touch, and whether that flight crossed the net
    for (let t = 0; t < ticks; t++) {
      const mine = m.stats.touches[1], all = m.stats.touches[0] + m.stats.touches[1];
      for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) if (e.kind === 'point') points[e.winner]!++;
      if (apex !== null && (m.stats.touches[0] + m.stats.touches[1] !== all || m.phase !== 'play')) {
        if (over) { flights++; if (apex < LOB_Y) lobs++; }
        apex = null;
      }
      if (m.stats.touches[1] !== mine) { apex = m.ball.y; over = false; }
      if (apex !== null) { apex = Math.min(apex, m.ball.y); if (m.ball.x < NET_X) over = true; }
    }
  }
  return { flights, lobShare: lobs / flights, pointShare: points[1]! / (points[0]! + points[1]!) };
}

/** The classic bot of today, recorded before personalities existed: seed 9, bots level 1, 3000 idle ticks. */
const CLASSIC_TODAY = { checksum: 4173812163, draws: 678 };

describe('bot personalities (#1724)', () => {
  it('classic plays exactly as the bot of today: same state, same random draws', () => {
    const cfg = botsConfig(1, ['classic', 'classic']), seeded = seededRng(9);
    let draws = 0;
    const rng = { next: () => { draws++; return seeded.next(); } };
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    for (let t = 0; t < 3000; t++) stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect({ checksum: checksumMatch(m) >>> 0, draws }).toEqual(CLASSIC_TODAY);
  });

  // Measured at 40 seeds: classic lobs about a third of its balls over the net at every level, the lobber about half or more;
  // its point share against classic rises by 0.03 to 0.12 (lobs are hard for the classic bot).
  it.each([0, 1, 2])('level %i: the lobber lobs clearly more often than classic and stays near its point share', level => {
    const classic = styleOf('classic', level, 40), lobber = styleOf('lobber', level, 40);
    expect(classic.flights, 'classic flights').toBeGreaterThan(150);
    expect(lobber.flights, 'lobber flights').toBeGreaterThan(150);
    expect(lobber.lobShare > classic.lobShare * 1.25, `lobber: lob share not above classic (${lobber.lobShare.toFixed(3)} vs ${classic.lobShare.toFixed(3)})`).toBe(true);
    expect(lobber.pointShare, `lobber point share ${lobber.pointShare.toFixed(3)} vs classic ${classic.pointShare.toFixed(3)}`).toBeLessThan(classic.pointShare + 0.15);
  });
});
