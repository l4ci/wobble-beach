import { describe, expect, it } from 'vitest';
import { QUARTER_IDS, type SeasonId } from '../../../src/data/seasons';
import { BALL_ITEMS, weekBall } from '../../../src/data/balls';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { ITEMS, cosmeticById } from '../../../src/data/items';
import { SEASON_PICKS, seasonPicks } from '../../../src/data/season-picks';
import { WEEK_SETS } from '../../../src/data/theme-weeks';
import { setOffer, setSeason } from '../../../src/profile/cosmetic-sets';
import { shopItems } from '../../../src/profile/shop';

/** The items of a list entry: every colour of a part, or the one ball or colour. */
const itemsOf = (id: string) => { const variants = ITEMS.filter(item => item.part === id); return variants.length ? variants : [cosmeticById(id)!]; };

describe('what fits spring, summer and autumn (#3143)', () => {
  it.each(QUARTER_IDS)('%s names sets and items of the game that stay on sale all year', id => {
    for (const set of SEASON_PICKS[id].sets) expect([setSeason(cosmeticSetById(set)!), setOffer([], cosmeticSetById(set)!).offered], set).toEqual([undefined, true]);
    for (const item of SEASON_PICKS[id].items.flatMap(itemsOf)) expect('season' in item ? item.season : undefined, item.id).toBeUndefined();
  });
  it('names nothing twice, and nothing of a theme week', () => {
    const all = QUARTER_IDS.flatMap(id => [...SEASON_PICKS[id].sets.map(set => `set:${set}`), ...SEASON_PICKS[id].items]);
    expect(new Set(all).size).toBe(all.length);
    const weekSets = Object.values(WEEK_SETS).flat();
    expect(QUARTER_IDS.flatMap(id => SEASON_PICKS[id].sets).filter(set => weekSets.includes(set))).toEqual([]);
    const weekItems = weekSets.flatMap(set => cosmeticSetById(set)!.items);
    expect(QUARTER_IDS.flatMap(id => SEASON_PICKS[id].items.flatMap(itemsOf)).filter(item => weekItems.includes(item.id))).toEqual([]);
  });
  it('has no list for a holiday, winter or a theme week', () => {
    for (const id of ['winter', 'halloween', 'weekFairy', undefined] satisfies (SeasonId | undefined)[]) expect(seasonPicks(id)).toBeUndefined();
  });
  it('gives each season one ball for 110 gold, sold only then', () => {
    expect(QUARTER_IDS.map(id => weekBall(id)?.id)).toEqual(['ball:blossom', 'ball:palm', 'ball:leaf']);
    for (const id of QUARTER_IDS) {
      const balls = BALL_ITEMS.filter(ball => ball.season === id);
      expect(balls.map(ball => [ball.price, ball.rarity]), id).toEqual([[110, 'shell']]);
      expect(shopItems([]).some(item => item.id === balls[0]!.id), id).toBe(false);
      expect(shopItems([id]).some(item => item.id === balls[0]!.id), id).toBe(true);
    }
  });
});
