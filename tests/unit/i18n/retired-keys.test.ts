import { describe, expect, it } from 'vitest';
import { context } from '../../../src/i18n/context';
import type { Msg } from '../../../src/i18n/types';

// Keys whose screen is gone stay gone in every catalogue and in the translator context.
const modules = import.meta.glob<Record<string, Record<string, Msg>>>(
  '../../../src/i18n/lang/*/index.ts', { eager: true },
);
/** #1815: the bot personality is never shown, so its setup row, chips and lines have no text.
 * #1835: the wardrobe showcase has one tab per season (screens.shop.seasonName.*), so the combined Seasonal label has no reader.
 * #2274: no code reads the wardrobe save note or the shop sale badge.
 * #2881: the statistics lost their gold and fault tiles; wins, losses and tournaments have texts with their number (screens.stats.*).
 * #2882: the leaderboard lost its help rows.
 * #2883: a replay card has no match number and no group heading; the empty list has a title and a text.
 * #2934: the wardrobe has one list of categories, so the Wobble group has no name.
 * #2888: the profile menu and the Account panel replace the profile header, its tabs and the pill suffixes. */
const RETIRED = /^(team\.(bots|who|newPlayer)$|screens\.inv\.wobble$|account\.(pill\.|note\.(guest|local)$|status\.guest)|screens\.title\.(player|profile)$|screens\.ownProfile\.localNote$|screens\.profile\.(boardTitle|visibility|visibilityHint|xpLeft|milestone)$|menu\.setup\.personality(\.|$)|menu\.setup\.mainMenu$|menu\.setup\.continue$|screens\.shop\.seasonal$|screens\.inv\.note$|screens\.shop\.onSale$|screens\.stat\.(wins|losses|faults|botWins|tournaments|gold)$|screens\.statGroup\.(match|foe|time)$|screens\.leaderboard\.(activeHint|regionHint|rules)$|screens\.replays\.(empty|round|groupOld)$)/;

describe('retired text keys', () => {
  it('finds every catalogue', () => {
    expect(Object.keys(modules).length).toBeGreaterThanOrEqual(8);
  });
  for (const [path, module] of Object.entries(modules)) {
    const code = path.split('/').at(-2)!;
    it(`${code} has no retired keys`, () => {
      expect(Object.keys(module[code]!).filter(k => RETIRED.test(k))).toEqual([]);
    });
  }
  it('the translator context has no retired keys', () => {
    expect(Object.keys(context).filter(k => RETIRED.test(k))).toEqual([]);
  });
});
