import { QUARTER_IDS, type QuarterId, type SeasonId } from '../config/sky';

export interface SeasonPicks { sets: readonly string[]; items: readonly string[] }

/**
 * Sets and single items (base ids) that fit spring, summer or autumn (#3143), in wardrobe order. The season's category lists them after what
 * is sold only then. They keep their price, their level and their place in the other categories, and stay on sale all year.
 */
export const SEASON_PICKS: Readonly<Record<QuarterId, SeasonPicks>> = {
  spring: { sets: ['bee', 'beekeeper', 'frog'], items: ['flowercrown', 'ball:ladybird', 'ball:rainbow', 'color:Pastellregenbogen'] },
  summer: { sets: ['hawaii', 'sandcastle', 'icecream', 'surfer', 'flamingo'], items: ['swimring', 'sunsticker', 'zincstripe', 'ball:watermelon', 'ball:citrus', 'color:Sonnenuntergang'] },
  autumn: { sets: ['farmer', 'harbourkeeper', 'detective'], items: ['kitefestival', 'beret', 'ball:hedgehog', 'color:Senf', 'color:Bordeaux'] },
};

/** What fits `season`; undefined for a holiday, winter or a theme week. */
export const seasonPicks = (season: SeasonId | undefined): SeasonPicks | undefined => { const id = QUARTER_IDS.find(quarter => quarter === season); return id && SEASON_PICKS[id]; };
