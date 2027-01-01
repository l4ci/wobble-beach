import { ACH, ownedCounts } from '../data/achievements';
import type { CosmeticSet } from '../data/cosmetic-sets';
import { achTier, achTierGold, claimAchievement as payAchievement, claimGoldBetween, mutateWithUnlocks, type AchievementUnlock } from '../profile/achievements';
import { levelFor } from '../profile/economy';
import { serverMeasured, serverUnlockGold } from '../profile/server-achievements';
import type { AchievementRewardsUi } from '../ui/context';
import { buy, buySet as buySetParts, buyStatus, setBuyStatus, type BuyStatus } from '../profile/shop';
import type { Profile, ProfileStats } from '../config/types';
import type { QuestState } from '../config/quests';
import { MILESTONE_ITEMS } from '../data/level-rewards';
import { itemSeasons } from './seasons';
import type { CommandResult, EconomyMode, EconomyService, EconomyView } from './economy-service';

/** A command the server did not book. */
export type NotBooked = Exclude<CommandResult, { kind: 'ok' }>;
/** `unlocks`: the achievement tiers a write to the inventory or stats crossed (a local purchase, a mirrored server booking). */
type Wrote = { unlocks: readonly AchievementUnlock[] };
/**
 * What a purchase came to; the profile service turns it into the player's feedback. `refused`: the check before any request
 * (against the server's gold and items on a live profile). `offline`: the server owns the numbers and cannot be reached.
 */
export type BuyOutcome =
  | ({ kind: 'bought' } & Wrote)
  | ({ kind: 'refused'; status: Exclude<BuyStatus, { kind: 'buyable' }> } & Wrote)
  | ({ kind: 'not-booked'; result: NotBooked } & Wrote)
  | { kind: 'offline' };
/** An achievement claim. `none`: nothing to pay and nothing asked. `stopped`: the tier the server did not book; the paid ones stay. */
export type ClaimOutcome =
  | { kind: 'none' }
  | ({ kind: 'claimed'; gold: number; stopped?: NotBooked } & Wrote)
  | { kind: 'offline' };
/** A quest claim. `claim`: store the claim in the quest state (paid locally, or the server's receipt) and resolve its gold. */
export type QuestOutcome =
  | { kind: 'claim'; claim(): Promise<number> }
  | { kind: 'not-booked'; result: NotBooked }
  | { kind: 'offline' };

type Maybe<T> = T | Promise<T>;

/**
 * The economy of the profiles on this device (#1600): every money command (buy item, buy set, claim tier, claim quest) and
 * who owns the numbers. The mode is read once per command, here; a `local` profile is served by the profile layer, a live one
 * by the server's economy, an offline one by neither.
 */
export interface EconomyPort {
  /** `local`: the client owns the numbers; `live`: the server does; `offline`: the server does (or may) and cannot answer now. */
  mode(profileId: string): EconomyMode;
  /**
   * The award rule (#1346, #1347 T9): no local award of gold, XP or items while the server owns the numbers, and none while
   * the first economy read of a signed-in account is still pending (the server may own them; that reads as `offline`).
   * Only a `local` profile is paid on this device.
   */
  awardsLocally(profileId: string): boolean;
  /**
   * The award guard (#1346, #1997): every settlement that pays gold, XP or items (game, tournament, AFK) runs through here.
   * Unless the profile awards locally, `run` still counts games, wins, points and achievement progress, but gold, XP and the
   * inventory stay as they were: the server's ledger is the only writer of those numbers. `run` starts from the server's XP, with
   * every level up to it paid, so the card shows the levels and the level gold the server books (#2900). While that XP stays the same,
   * a level a card has listed counts as paid too.
   */
  settle<T>(p: Profile, st: ProfileStats, run: () => T): T;
  /**
   * The server alone books the profiles' career first-win gold (#1725): an account is signed in, in any economy mode. Before the
   * economy is live the gold waits on the server, so this device never pays it (else the opening would take it and pay it twice).
   */
  careerGoldOnServer(): boolean;
  /** The server's booked gold, XP and items of a live profile; null when the client owns them or nothing is cached. */
  view(profileId: string): Pick<EconomyView, 'gold' | 'xp' | 'owned'> | null;
  buyItem(p: Profile, id: string): Maybe<BuyOutcome>;
  buySet(p: Profile, set: CosmeticSet): Maybe<BuyOutcome>;
  /** Pays every open tier of achievement `id`; a live profile up to `rewardTier`, the tier the server's rewards allow. */
  claimTier(p: Profile, id: string, rewardTier?: number): Maybe<ClaimOutcome>;
  /** The gold a tier just reached pays, for its notice (#2937): what the table says for a local profile, else what the server is known to pay. */
  unlockGold(profileId: string, unlock: Pick<AchievementUnlock, 'id' | 'tier' | 'gold'>): number;
  /** `p`: the profile on this device, null when it is not here (its claim stays local). */
  claimQuest(p: Profile | null, profileId: string, instanceId: string): Maybe<QuestOutcome>;
  /** An intentional activation of the profile (#1549): the W01 visit and the economy read. */
  activated(profileId: string): void;
  /** The quests the player sees (#1549): undefined while the client owns them, else the server's state (null: none read). */
  quests(profileId: string): QuestState | null | undefined;
}

export interface EconomyPortDeps {
  /** The stored stats of a profile, made on first use. */
  stats(p: Profile): ProfileStats;
  /** Saves the profiles (and with them the public board entry). */
  saveProfile(): void;
  saveStats(profileId: string): void;
  /** The quest service's claim: pays the gold, or with `unpaid` stores only the server's receipt and announces its `booked` gold. */
  claimQuest(profileId: string, instanceId: string, opts?: { unpaid?: boolean; booked?: number }): Promise<number>;
}

/** The server's side the port needs. */
export type ServerEconomy = Pick<EconomyService, 'mode' | 'view' | 'command' | 'visit' | 'quests' | 'signedIn' | 'account'>;

type Adapter = Pick<EconomyPort, 'buyItem' | 'buySet' | 'claimTier'> & {
  claimQuest(profileId: string, instanceId: string): Maybe<QuestOutcome>;
};

const MILESTONE_IDS: ReadonlySet<string> = new Set(Object.values(MILESTONE_ITEMS));
const NONE = { kind: 'none' } as const, OFFLINE = { kind: 'offline' } as const;
const refusedClaimed = (res: NotBooked): boolean => res.kind === 'refused' && res.error === 'claimed';

/** Writes the inventory or stats of `p` once, saves profile and stats, and returns the tiers crossed (snapshot before `run`). */
function writer(d: EconomyPortDeps) {
  return (p: Profile, run: () => void): readonly AchievementUnlock[] =>
    mutateWithUnlocks({ stats: () => d.stats(p), owned: () => ownedCounts(p.inventory), name: p.name, withName: false }, () => {
      run();
      d.saveProfile(); d.saveStats(p.id);
    }).unlocks;
}

/** The client owns the numbers: the profile layer's buy and pay functions, synchronous. */
function localAdapter(d: EconomyPortDeps): Adapter {
  const write = writer(d);
  return {
    buyItem(p, id) {
      const seasons = itemSeasons(), status = buyStatus(p, d.stats(p), id, seasons);
      if (status.kind !== 'buyable') return { kind: 'refused', status, unlocks: [] };
      return { kind: 'bought', unlocks: write(p, () => buy(p, d.stats(p), id, seasons)) };
    },
    buySet(p, set) {
      const seasons = itemSeasons(), status = setBuyStatus(p, d.stats(p), set, seasons);
      if (status.kind !== 'buyable') return { kind: 'refused', status, unlocks: [] };
      return { kind: 'bought', unlocks: write(p, () => buySetParts(p, d.stats(p), set.id, seasons)) };
    },
    claimTier(p, id) {
      const { result: gold, unlocks } = mutateWithUnlocks(
        { stats: () => d.stats(p), owned: () => ownedCounts(p.inventory), name: p.name, withName: false },
        (st, owned) => payAchievement(st, id, owned), (gold: number) => gold > 0,
      );
      if (gold <= 0) return NONE;
      d.saveStats(p.id);
      return { kind: 'claimed', gold, unlocks };
    },
    claimQuest: (profileId, instanceId) => ({ kind: 'claim', claim: () => d.claimQuest(profileId, instanceId) }),
  };
}

/**
 * The server owns the numbers (#1346 slice 4): one command per purchase or tier; gold and XP stay the server's. The local
 * checks run against the server's gold and items, so an obvious refusal needs no request. A booking is mirrored into the
 * inventory (adds only); a claim is recorded as claimed (`achClaims`, the quest's receipt), never paid locally.
 */
function serverAdapter(svc: ServerEconomy, d: EconomyPortDeps): Adapter {
  const write = writer(d);
  /** Mirrors the server's items into the inventory (adds only); `extra`: what a reply just booked. */
  const mirror = (p: Profile, extra: readonly string[] = []): readonly AchievementUnlock[] => {
    const missing = [...(svc.view(p.id)?.owned ?? []), ...extra].filter(i => !p.inventory.includes(i));
    return missing.length ? write(p, () => { p.inventory.push(...new Set(missing)); }) : [];
  };
  /** The profile and stats as the server holds them: its items added, its gold and XP. Null without a cached view. */
  const asServer = (p: Profile): { p: Profile; st: ProfileStats } | null => {
    const v = svc.view(p.id);
    return v ? { p: { ...p, inventory: [...new Set([...p.inventory, ...v.owned])] }, st: { ...d.stats(p), gold: v.gold, xp: v.xp } } : null;
  };
  /** One shop command after the local check; `booked`: the items an `ok` reply booked, `owned`: the items a refused `owned` mirrors. */
  function shop(p: Profile, status: BuyStatus, send: () => Promise<CommandResult>, booked: (res: Extract<CommandResult, { kind: 'ok' }>) => readonly string[], owned: readonly string[]): Maybe<BuyOutcome> {
    if (status.kind !== 'buyable') return { kind: 'refused', status, unlocks: status.kind === 'owned' ? mirror(p) : [] };
    return send().then((res): BuyOutcome => res.kind === 'ok'
      ? { kind: 'bought', unlocks: mirror(p, booked(res)) }
      : { kind: 'not-booked', result: res, unlocks: res.kind === 'refused' && res.error === 'owned' ? mirror(p, owned) : [] });
  }
  return {
    buyItem(p, id) {
      const server = asServer(p);
      if (!server) return OFFLINE;   // a live mode always has a view; without one nothing can be checked or sent
      return shop(p, buyStatus(server.p, server.st, id, itemSeasons()), () => svc.command({ kind: 'shop', profileId: p.id, itemId: id }), () => [id], [id]);
    },
    buySet(p, set) {
      const server = asServer(p);
      if (!server) return OFFLINE;
      return shop(p, setBuyStatus(server.p, server.st, set, itemSeasons()), () => svc.command({ kind: 'set', profileId: p.id, setId: set.id }),
        res => ('items' in res.reply ? res.reply.items : []), set.items);   // refused `owned`: the server owns every part
    },
    /**
     * One command per open paid tier, in order; stops at the first tier the server did not book. A gold-free tier sends
     * nothing (the server books it as `unpaid`, which would stop the claim) and is recorded like a paid one, as a local claim
     * records it (#1617). With no open tier paying gold nothing is asked or recorded, as locally.
     */
    async claimTier(p, id, rewardTier) {
      const ac = ACH.find(a => a.id === id);
      if (!ac) return NONE;
      const st = d.stats(p), from = st.achClaims?.[id] ?? 0;
      const here = achTier(ac, st, ownedCounts(p.inventory));
      // What the server measures itself can be ahead of this device; everything else is claimed only as far as both agree.
      const reached = serverMeasured(id) ? rewardTier ?? here : Math.min(here, rewardTier ?? ac.thresholds.length);
      if (claimGoldBetween(id, from, reached) <= 0) return NONE;
      let gold = 0, stopped: NotBooked | undefined;
      for (let tier = from + 1; tier <= reached; tier++) {
        if (achTierGold(ac, tier) > 0) {
          const res = await svc.command({ kind: 'achievement', profileId: p.id, id, tier });
          if (res.kind === 'ok') {
            const paid = 'gold' in res.reply ? res.reply.gold : 0;
            gold += paid;
            // Both rise together, so the achievement's value stays; the next save reply sets `goldEarned` to the same sum.
            if (id === 'goldearned') { st.goldEarned = (st.goldEarned ?? 0) + paid; st.achOwnGold = (st.achOwnGold ?? 0) + paid; }
          }
          else if (!refusedClaimed(res)) { stopped = res; break; }
        }
        st.achClaims = { ...st.achClaims, [id]: tier };
        d.saveStats(p.id);
      }
      return { kind: 'claimed', gold, unlocks: [], ...(stopped ? { stopped } : {}) };
    },
    async claimQuest(profileId, instanceId) {
      const res = await svc.command({ kind: 'quest', profileId, questId: instanceId });
      if (res.kind !== 'ok' && !refusedClaimed(res)) return { kind: 'not-booked', result: res };
      const booked = res.kind === 'ok' && 'gold' in res.reply ? res.reply.gold : 0;
      // The local quest state stores the receipt only (`unpaid`), so it shows the quest as claimed.
      return { kind: 'claim', claim: async () => { await d.claimQuest(profileId, instanceId, { unpaid: true, booked }); return booked; } };
    },
  };
}

/** The server owns the numbers and cannot be reached: nothing is sent, nothing is paid. */
const offlineAdapter: Adapter = { buyItem: () => OFFLINE, buySet: () => OFFLINE, claimTier: () => OFFLINE, claimQuest: () => OFFLINE };

/**
 * The port with its local adapter; `connect` adds the server's economy once the account wiring built it (it needs the identity,
 * which is built after the profile service). Until then, and without an account API, every profile is `local`.
 */
export function createEconomyPort(d: EconomyPortDeps): { port: EconomyPort; connect(server: ServerEconomy, rewards?: Pick<AchievementRewardsUi, 'tiers'>): void } {
  const local = localAdapter(d);
  let server: { svc: ServerEconomy; adapter: Adapter; rewards?: Pick<AchievementRewardsUi, 'tiers'> } | null = null;
  const mode = (profileId: string): EconomyMode => server?.svc.mode(profileId) ?? 'local';
  /** The one mode check of a command. */
  const adapterOf = (profileId: string): Adapter => {
    const m = mode(profileId);
    return m === 'local' || !server ? local : m === 'live' ? server.adapter : offlineAdapter;
  };
  /** Per profile: the level its last card reached, and the account and XP that card started from. Another account or XP makes it void. */
  const listed = new Map<string, { account: string | null; from: number; level: number }>();
  const port: EconomyPort = {
    mode,
    awardsLocally: profileId => mode(profileId) === 'local',
    settle(p, st, run) {
      if (port.awardsLocally(p.id)) return run();
      const { gold, xp, rewardLevel } = st, inventory = [...p.inventory], booked = port.view(p.id);
      // The stored XP misses every match the server booked, as it is set back below. Without a read yet, it is all there is.
      const account = server?.svc.account() ?? null, from = booked?.xp ?? xp, last = listed.get(p.id);
      const paid = booked ? levelFor(from) : rewardLevel ?? 1;
      try {
        st.xp = from;
        // The next match can end before a read brings the last one: from the same XP, its card must not list the same level again.
        st.rewardLevel = last && last.account === account && last.from === from ? Math.max(paid, last.level) : paid;
        const out = run();
        listed.set(p.id, { account, from, level: st.rewardLevel });
        return out;
      } finally {
        // The milestone items it just granted stay (maintainer decision on #1529, option b): the server keeps a sent one up to its level.
        const granted = p.inventory.filter(id => MILESTONE_IDS.has(id) && !inventory.includes(id));
        st.gold = gold; st.xp = xp;
        if (rewardLevel === undefined) delete st.rewardLevel; else st.rewardLevel = rewardLevel;
        p.inventory.splice(0, p.inventory.length, ...inventory, ...granted);
      }
    },
    careerGoldOnServer: () => server?.svc.signedIn() ?? false,
    view(profileId) {
      const v = server?.svc.view(profileId);
      return v ? { gold: v.gold, xp: v.xp, owned: v.owned } : null;
    },
    buyItem: (p, id) => adapterOf(p.id).buyItem(p, id),
    buySet: (p, set) => adapterOf(p.id).buySet(p, set),
    claimTier: (p, id, rewardTier) => adapterOf(p.id).claimTier(p, id, rewardTier),
    unlockGold: (profileId, u) => mode(profileId) === 'local' ? u.gold : serverUnlockGold(u.id, u.tier, server?.rewards?.tiers(profileId)),
    claimQuest: (p, profileId, instanceId) => (p ? adapterOf(p.id) : local).claimQuest(profileId, instanceId),
    activated(profileId) { if (server) void server.svc.visit(profileId); },
    quests: profileId => server?.svc.quests(profileId),
  };
  return { port, connect(svc, rewards) { server = { svc, adapter: serverAdapter(svc, d), rewards }; } };
}
