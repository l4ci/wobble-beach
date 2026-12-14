import { describe, expect, it } from 'vitest';
import { screenModel } from '../../../tools/ui-library/screen-fixture';
import type { FixtureContext } from '../../../tools/ui-library/types';
import { shopItems } from '../../../src/profile/shop';
import { gateLevelOf } from '../../../src/data/rarity';
import { thresholdFor } from '../../../src/profile/level';

const fixture = { locale: 'en', card: null as unknown as HTMLElement, emit: () => {} } satisfies FixtureContext;
// A plain shop item: priced, no level or season gate; the profile's xp clears its rarity gate, so only the gold decides.
const item = shopItems().find(i => i.price > 1 && !('level' in i && i.level) && !i.season)!;
const xp = thresholdFor(gateLevelOf(item.id) ?? 1);

describe('screenModel buyItem port (#2266)', () => {
  it('fails for an item the fixture profile cannot afford', async () => {
    const { ctx } = await screenModel(fixture, { profile: true, gold: 1, xp });
    expect(await ctx.actions.buyItem(item.id)).toBe(false);
    expect(ctx.session.profile!.inventory).not.toContain(item.id);
  });
  it('buys an affordable item and books it on the fixture profile', async () => {
    const { ctx } = await screenModel(fixture, { profile: true, gold: item.price, xp });
    expect(await ctx.actions.buyItem(item.id)).toBe(true);
    expect(ctx.session.profile!.inventory).toContain(item.id);
  });
});
