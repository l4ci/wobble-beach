import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOT_PERSONALITIES, type BotPersonalityId } from '../../../src/config/bot-personality';
import { measureStyle } from './support/bot-style';
import { winRate } from './support/strength';

/** Opt-in measurements for #2158; the usual balance tests keep their original samples and limits.
 * BOT_BALANCE_REPORT=1 pnpm exec vitest run tests/unit/sim/bot-balance-report.test.ts
 * BOT_BALANCE_OUT optionally saves the full report under the caller's project temp directory.
 */
describe.skipIf(process.env.BOT_BALANCE_REPORT !== '1')('serve-fix balance measurements (#2158)', () => {
  it('reports every personality and level; the lobber stays within 38–62 percent', () => {
    const report = (Object.keys(BOT_PERSONALITIES) as BotPersonalityId[]).flatMap(personality =>
      [0, 1, 2].map(level => ({ personality, level, ...measureStyle(personality, level, 30) })));
    console.table(report.map(row => ({ personality: row.personality, level: row.level, pointShare: row.pointShare, lobShare: row.lobShare, smashShare: row.smashShare, reversalsPerRally: row.reversalsPerRally, moveSpeed: row.moveSpeed })));
    if (process.env.BOT_BALANCE_OUT) writeFileSync(process.env.BOT_BALANCE_OUT, `${JSON.stringify(report, null, 2)}\n`);
    for (const row of report.filter(row => row.personality === 'lobber')) {
      expect(row.pointShare, `lobber level ${row.level}`).toBeGreaterThanOrEqual(0.38);
      expect(row.pointShare, `lobber level ${row.level}`).toBeLessThanOrEqual(0.62);
    }
  }, 300_000);

  it('checks easy classic over 2,000 seeded matches in the unchanged 45–55 percent band', () => {
    const matches = 2000, rate = winRate(0, matches, 1000);
    console.log(`easy classic: ${rate * 100}% over ${matches} matches (seeds 1000–2999, alternating sides)`);
    if (process.env.BOT_BALANCE_OUT) writeFileSync(`${process.env.BOT_BALANCE_OUT}.strength.json`, `${JSON.stringify({ matches, seed0: 1000, rate })}\n`);
    expect(rate).toBeGreaterThanOrEqual(0.45);
    expect(rate).toBeLessThanOrEqual(0.55);
  }, 600_000);
});
