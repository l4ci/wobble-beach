import { expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { settleVerified } from '../../../src/profile/canonical-match';
import { newProfileStats } from '../../../src/profile/model';
import type { ReplayRules } from '../../../src/sim/replay';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';

installMoves(MOVES);
const rules: ReplayRules = { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1 };
const won = { winner: 0, score: [15, 9], sets: [1, 0], setScores: [[15, 9]], smashes: [3, 1], playSeconds: 120 } as const;
const settle = (r: ReplayRules, weekendFactor = 1) => {
  const st = newProfileStats();
  const s = settleVerified(st, won, r, 0, { hour: 12, inventory: [], firstWinGold: true, weekendFactor });
  return { st, s };
};

it('a playtest match pays the usual gold and XP and changes nothing else (#2982)', () => {
  const { st, s } = settle({ ...rules, moves: 1 }), usual = settle(rules);
  expect(s?.award?.gold).toBeGreaterThan(0);
  expect(s?.view).toMatchObject({ xp: usual.s!.view!.xp, goldPoints: usual.s!.view!.goldPoints });
  expect(s?.view?.firstWinGold).toBeUndefined();
  const { gold, xp, goldEarned, ...rest } = st, { gold: _g, xp: _x, goldEarned: _e, ...fresh } = newProfileStats();
  expect(gold).toBe(goldEarned); expect(xp).toBe(s?.award?.xp);
  expect({ ...rest, rewardLevel: fresh.rewardLevel }).toEqual(fresh);   // the level reward belongs to the XP
});

it('a playtest match gets the weekend bonus like every unrated match (#2982)', () => {
  expect(settle({ ...rules, moves: 1 }, 2).s!.award!.gold).toBe(settle({ ...rules, moves: 1 }).s!.award!.gold * 2);
});
