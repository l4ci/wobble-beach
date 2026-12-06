import { describe, expect, it, vi } from 'vitest';
import { releaseOf } from '../../../src/data/releases';
import { featuredShop, shopTabs } from '../../../src/profile/shop';

/** A permanent colour and ball of a later release, as if they shipped after the library's sample cap (#2001). */
const LATER = '99.0.0', NEW_COLOUR = 'color:Neu', NEW_BALL = 'ball:neu';
vi.mock('../../../src/data/items', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/data/items')>();
  const paid = real.COLOR_ITEMS.find(c => !real.FREE_ITEMS.includes(c.id) && !('season' in c && c.season))!;
  return { ...real, COLOR_ITEMS: [...real.COLOR_ITEMS, { ...paid, id: 'color:Neu' }] };
});
vi.mock('../../../src/data/balls', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/data/balls')>();
  const paid = real.BALL_ITEMS.find(b => !('season' in b && b.season) && b.price > 0)!;
  return { ...real, BALL_ITEMS: [...real.BALL_ITEMS, { ...paid, id: 'ball:neu' }] };
});
vi.mock('../../../src/data/releases', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/data/releases')>();
  return { ...real, releaseOf: (item: { id: string }) => (item.id === 'color:Neu' || item.id === 'ball:neu' ? '99.0.0' : real.releaseOf(item as never)) };
});

const CAP = '0.23.0';

describe('the New tab under a release cap (#2001)', () => {
  it('keeps the capped release when a permanent colour or ball of a later release ships', () => {
    expect(releaseOf({ id: NEW_COLOUR } as never)).toBe(LATER);
    const newest = featuredShop([], CAP).newest;
    expect(newest?.release).toBe(CAP);
    expect(newest?.items.map(i => i.id)).not.toContain(NEW_COLOUR);
    expect(newest?.items.map(i => i.id)).not.toContain(NEW_BALL);
    expect(newest?.items.length).toBeGreaterThan(0);
  });
  it('without a cap, the later colour and ball are the New tab', () => {
    expect(featuredShop([]).newest?.release).toBe(LATER);
    expect(shopTabs([], [])).toContain('featured');
  });
});
