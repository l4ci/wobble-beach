import { describe, expect, it } from 'vitest';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig } from '../../../src/sim/types';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
/** A flight that peaks above this y (the top edge of the court is 0) counts as a lob. */
const LOB_Y = -100;

function botsConfig(level: number, personality: [BotPersonalityId, BotPersonalityId]): MatchConfig {
  return { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level }), personality };
}

/** Bot vs bot: side 0 classic, side 1 `p`. Share of side 1's touches whose following flight peaks above LOB_Y. */
function lobShare(p: BotPersonalityId, level: number, seeds: number, ticks = 4000): { touches: number; share: number } {
  let touches = 0, lobs = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const cfg = botsConfig(level, ['classic', p]), rng = seededRng(seed);
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    let apex: number | null = null;   // highest point (lowest y) since side 1's last touch, while that flight lasts
    for (let t = 0; t < ticks; t++) {
      const mine = m.stats.touches[1], all = m.stats.touches[0] + m.stats.touches[1];
      stepMatch(m, cfg, [IDLE, IDLE], rng);
      if (apex !== null && (m.stats.touches[0] + m.stats.touches[1] !== all || m.phase !== 'play')) { if (apex < LOB_Y) lobs++; apex = null; }
      if (m.stats.touches[1] !== mine) { touches++; apex = m.ball.y; }
      if (apex !== null) apex = Math.min(apex, m.ball.y);
    }
  }
  return { touches, share: lobs / touches };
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

  it('the lobber lobs clearly more often than classic', () => {
    for (const level of [0, 1, 2]) {
      const classic = lobShare('classic', level, 30), lobber = lobShare('lobber', level, 30);
      expect(classic.touches, `level ${level}: classic touches`).toBeGreaterThan(200);
      expect(lobber.touches, `level ${level}: lobber touches`).toBeGreaterThan(200);
      expect(lobber.share > classic.share * 1.3, `level ${level}: lobber: lob share not above classic (${lobber.share.toFixed(3)} vs ${classic.share.toFixed(3)})`).toBe(true);
    }
  });
});
