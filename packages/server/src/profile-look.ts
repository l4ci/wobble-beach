import type { ProfileLook } from '@wobble/shared';
import { DEFAULT_BALL, DEFAULT_COLOR, FREE_ITEMS, colorItemId, defaultSkinRef } from '@wobble/shared/match';
import { earnedMilestones } from './economy-fence';
import type { LedgerStore } from './ledger';

/**
 * The items a profile owns as the server sees it (#2325 T2): the free items, what the economy read lists as owned (the cutover
 * opening plus the purchases, `profileEconomy`) and the milestone cosmetics of the level its XP reached. The save fence
 * (`fenceCollection`) checks worn equipment against the same sources.
 */
export async function ownedItems(ledger: Pick<LedgerStore, 'profileEconomy'>, accountId: string, profileId: string): Promise<ReadonlySet<string>> {
  const economy = await ledger.profileEconomy(accountId, profileId);
  return new Set([...FREE_ITEMS, ...economy.owned, ...earnedMilestones(economy.xp)]);
}

/**
 * The published look with only owned items (#2325 T2, AC-9): a part the profile does not own is dropped; a head shape, colour or
 * ball it does not own becomes the free default (`bumps`, `DEFAULT_COLOR`, `DEFAULT_BALL`). Built field by field, so nothing else
 * of the body is stored. The colour is owned as the item `color:<name>`.
 */
export function ownedLook(look: ProfileLook, owned: ReadonlySet<string>): ProfileLook {
  return {
    skin: owned.has(look.skin) ? look.skin : defaultSkinRef().id,
    parts: [...new Set(look.parts.filter(id => owned.has(id)))],
    color: owned.has(colorItemId(look.color as Parameters<typeof colorItemId>[0])) ? look.color : DEFAULT_COLOR,
    ball: owned.has(look.ball) ? look.ball : DEFAULT_BALL,
  };
}
