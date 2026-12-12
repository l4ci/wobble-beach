import { PROTECTED_PROFILE_FIELDS, type AccountCollection, type ProtectedProfileField } from '@wobble/shared';
import { clampCareerStep, defaultSkinRef, FREE_ITEMS, LEGACY_MILESTONE_LEVELS, levelFor, milestoneItemsUpTo } from '@wobble/shared/match';
import { claimOf } from './achievement-claims';
import { AccountSaveError } from './account-save-store';
import { EMPTY_BALANCE } from './ledger';
import type { MatchStore } from './match-store';
import type { DocStore } from './store';

/**
 * The save fence of the economy cutover (#1347 T2): while the economy is live the server owns the protected fields
 * (`PROTECTED_PROFILE_FIELDS`), so every account-save write path stores the server's view of them and the rest as sent.
 */

/** The server's values of the protected fields of one profile. A profile the server never booked has the fresh economy. */
export interface ProfileView { gold: number; xp: number; inventory: readonly string[]; goldEarned: number; rewardStreak: number; rewardLevel: number; achClaims: Readonly<Record<string, number>>; careerStep: number; firstWinGold?: true }
// The view holds exactly the protected fields: a field added to one list and not the other fails the type check.
const exact: [ProtectedProfileField] extends [keyof ProfileView] ? [keyof ProfileView] extends [ProtectedProfileField] ? true : never : never = true;
void exact;

/** Stats fields that the client codec leaves absent until used (`stats-codec.ts`), with the value an absent one stands for. */
const ABSENT_MEANS: Partial<Record<ProtectedProfileField, (v: ProfileView[ProtectedProfileField]) => boolean>> = {
  goldEarned: v => v === 0, rewardStreak: v => v === 0, rewardLevel: v => v === 1, achClaims: v => v !== undefined && Object.keys(v).length === 0, careerStep: v => v === 0, firstWinGold: v => v !== true,
};
const STATS_FIELDS = PROTECTED_PROFILE_FIELDS.filter(k => k !== 'inventory');
const DOC_KEY = /^(profile|stats):(.+)$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The profile id of a `profile:<id>` or `stats:<id>` key; null for any other document. */
export const profileIdOf = (key: unknown): string | null => typeof key === 'string' ? DOC_KEY.exec(key)?.[2] ?? null : null;

/**
 * The collection with the server's view in every protected field: `inventory` of each `profile:<id>` (with the milestone items
 * of reached levels, `fencedInventory`), the rest of each `stats:<id>`. Worn equipment is limited to that inventory or free
 * items. Every other document and field stays as sent. A field the client codec leaves absent stays absent while its
 * view is the value absence stands for, so an untouched profile keeps its bytes. Runs on the request body before it is
 * normalised, so the plausibility checks see the fenced document: a document that is no record passes through for them to refuse.
 * `keepHigherCareer` (#1725, the save choice of a kept local save only): a sent `careerStep` above the server's stays, so a guest
 * who signs in keeps the higher step; no gold is paid for it (`career.ts`). This selection also preserves a guest's
 * first-win receipt. Every other path stores the server's receipt and step.
 */
export function fenceCollection(incoming: AccountCollection, viewOf: (profileId: string) => ProfileView, keepHigherCareer = false): AccountCollection {
  return incoming.map(d => {
    if (!isRecord(d) || !isRecord(d.body)) return d;
    const id = profileIdOf(d.key);
    if (id === null) return d;
    const view = viewOf(id), sent = d.body;
    if (d.key.startsWith('profile:')) {
      const inventory = fencedInventory(sent.inventory, view);
      // Check equipment against the fenced inventory, never against ownership claimed by the client.
      const owns = (id: unknown): id is string => typeof id === 'string' && (FREE_ITEMS.includes(id) || inventory.includes(id));
      const skin = isRecord(sent.skin) ? { ...sent.skin,
        id: owns(sent.skin.id) ? sent.skin.id : defaultSkinRef().id,
        parts: Array.isArray(sent.skin.parts) ? sent.skin.parts.filter(owns) : sent.skin.parts,
      } : sent.skin;
      return { ...d, body: { ...sent, inventory, ...('skin' in sent ? { skin } : {}) } };
    }
    const body: Record<string, unknown> = { ...sent };
    for (const k of STATS_FIELDS) {
      if (!(k in sent) && ABSENT_MEANS[k]?.(view[k])) continue;
      if (k === 'firstWinGold') {
        if (view.firstWinGold === true || (keepHigherCareer && sent.firstWinGold === true)) body[k] = true;
        else delete body[k];
        continue;
      }
      body[k] = k === 'achClaims' ? { ...view.achClaims } : k === 'careerStep' && keepHigherCareer ? Math.max(view.careerStep, sentCareerStep(sent.careerStep)) : view[k];
    }
    return { ...d, body };
  });
}

/** A sent `careerStep` as a step: anything that is no finite number is 0. */
const sentCareerStep = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? clampCareerStep(v) : 0);

/**
 * The server's owned items plus the milestone cosmetics the client sent for levels the server's XP reached: the client grants
 * those itself (`settle.ts`) and the ledger books none (#1529, option b). Hats granted at the old thresholds remain eligible
 * (#2324): the server has no per-hat grant receipt. This allowance retains sent hats; it never grants absent ones. Every other
 * sent item the server does not know is dropped.
 */
function fencedInventory(sent: unknown, view: ProfileView): string[] {
  const earned = earnedMilestones(view.xp);
  const granted = Array.isArray(sent) ? sent.filter((id): id is string => typeof id === 'string' && earned.has(id)) : [];
  return [...new Set([...view.inventory, ...granted])];
}

/** The milestone cosmetics a profile with `xp` has reached, at today's and at the old thresholds (#2324). */
export function earnedMilestones(xp: number): Set<string> {
  const level = levelFor(xp);
  return new Set([...milestoneItemsUpTo(level), ...Object.entries(LEGACY_MILESTONE_LEVELS).filter(([, originalLevel]) => originalLevel <= level).map(([id]) => id)]);
}

/** Profile ids of a request body or stored collection, for `profileViews`; anything that is no document is skipped. */
export const profileIdsOf = (collection: unknown): string[] =>
  Array.isArray(collection) ? collection.flatMap(d => { const id = isRecord(d) ? profileIdOf(d.key) : null; return id === null ? [] : [id]; }) : [];

/**
 * The server's view of each profile: gold, XP and owned items from the economy read (`profileEconomy`, the numbers
 * `GET /account/economy/:profileId` serves), the reward counters from the ledger balance settlement reads, and the claimed
 * achievement tiers from the frozen baseline (#1481) plus the tiers the ledger booked since. Read before the save's own
 * transaction: a booking between the two reaches the save on its next write.
 */
export async function profileViews(store: Pick<DocStore, 'ledger' | 'achievements'> & { matches: Pick<MatchStore, 'careerStep'> }, accountId: string, ids: readonly string[]): Promise<Map<string, ProfileView>> {
  const views = new Map<string, ProfileView>();
  const unique = [...new Set(ids)];
  if (!unique.length) return views;
  const booked = new Map<string, Record<string, number>>();
  for (const e of await store.ledger.entries(accountId)) {
    const c = e.source === 'achievement' ? claimOf(e) : null;
    if (!c) continue;
    const tiers = booked.get(c.profileId) ?? {};
    tiers[c.id] = Math.max(tiers[c.id] ?? 0, c.tier); booked.set(c.profileId, tiers);
  }
  for (const id of unique) {
    const [economy, balance, progress, careerStep, firstWinGold] = await Promise.all([store.ledger.profileEconomy(accountId, id), store.ledger.balance(accountId, id), store.achievements.progress(accountId, id), store.matches.careerStep(accountId, id), store.ledger.firstWinPaid(accountId, id)]);
    const b = balance ?? EMPTY_BALANCE, achClaims: Record<string, number> = { ...progress.baseline?.claims };
    for (const [a, tier] of Object.entries(booked.get(id) ?? {})) achClaims[a] = Math.max(achClaims[a] ?? 0, tier);
    views.set(id, { gold: economy.gold, xp: economy.xp, inventory: economy.owned, goldEarned: b.goldEarned, rewardStreak: b.rewardStreak, rewardLevel: b.rewardLevel, achClaims, careerStep, ...(firstWinGold ? { firstWinGold: true } : {}) });
  }
  return views;
}

/**
 * `viewOf` over views read ahead. A profile the read did not cover (the stored save changed in between) refuses the write as
 * a revision conflict: the client reads again and retries, and nothing is stored unfenced.
 */
export const viewsOf = (views: ReadonlyMap<string, ProfileView>) => (profileId: string): ProfileView => {
  const view = views.get(profileId);
  if (!view) throw new AccountSaveError('conflict');
  return view;
};
