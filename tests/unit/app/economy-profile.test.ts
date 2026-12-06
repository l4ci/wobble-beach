import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #1346 slice 4: the profile service spends and claims through the server while a profile is live. Real server on the memory
// store, real economy service; only the DOM-bound leaves are mocked (as in profile-service.test.ts).
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/ui/screens/shop', () => ({ itemLabel: (id: string) => id }));
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, hasGamepadApi: true }) }));
vi.mock('../../../src/game/skins', async orig => ({ ...(await orig<typeof import('../../../src/game/skins')>()), assignMenuSkins: vi.fn() }));

import type { AccountCollection } from '@wobble/shared';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { baselineOf } from '../../../packages/server/src/achievement-progress';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { createEconomyService } from '../../../src/app/economy-service';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { writeEconomyCache, readEconomyCache, readEconomyCommands } from '../../../src/storage/account-economy';
import { toast } from '../../../src/ui/components/toast';
import { t } from '../../../src/i18n';
import { economyApi, economyRig, fetchVia, oldBundle, type Held } from './economy-rig';
import { economyPortOf } from './support/economy-port';
import type { ServerEconomy } from '../../../src/app/economy-port';

const CAP = 'cap:rot', CAP_PRICE = 60, WITCH = 'witchhat';
const hostRng = seededRng(1);
const app = createAppState({ createFxState, rng: hostRng });
const S = app.session;
const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
const persistence = createPersistence({ app, repo, deviceRepo: repo });
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
/** The profile service; `server`: the server's economy as the account wiring connects it, absent for a guest. */
const serviceWith = (server?: ServerEconomy) => createProfileService({
  host: { app, repo, applyColors: vi.fn(), twoHumans: () => G.twoHumans(app) },
  persistence: { reportSave: persistence.reportSave, saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf },
  quests: { activateQuestProfile: vi.fn(), settleQuestMatch: vi.fn(), quests: { claim: vi.fn(async () => 0) } },
  economy: economyPortOf({ S, persistence, server }),
});
const draft = { name: 'Shopper', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<ReturnType<typeof serviceWith>['createProfile']>[0];
const titles = () => vi.mocked(toast).mock.calls.map(([c]) => (typeof c === 'string' ? c : c.title));

/**
 * An unlock toast fires 600 ms after its purchase or claim (`announceUnlocks`). On a real clock a set bought in one test toasts into
 * a later one on a slow run (#2080), so every test fakes the timeout and the real clock in `afterEach` drops what is still pending.
 */
const TIMERS = ['setTimeout', 'clearTimeout'] as const;
/** The fake clock of a test that also fixes the date. */
const fakeDate = (at: Date) => { vi.useFakeTimers({ toFake: [...TIMERS, 'Date'] }); vi.setSystemTime(at); };

beforeEach(() => { vi.useFakeTimers({ toFake: [...TIMERS] }); });
afterEach(() => { vi.useRealTimers(); vi.mocked(toast).mockClear(); });

/** A client profile with 500 local gold and a server that holds 100 of it for the same profile id. */
async function live(over: { economyLive?: boolean; serverGold?: number; oldBundle?: boolean; stats?: Record<string, unknown>; fail?: (url: string, method: string) => 'before' | 'after' | null; online?: () => boolean; startAt?: number } = {}) {
  const plain = serviceWith();
  const p = plain.createProfile(draft);
  const st = S.stats[p.id]!;
  st.gold = 500; Object.assign(st, over.stats ?? {});
  const r = await economyRig({ economyLive: over.economyLive ?? true, ...(over.startAt === undefined ? {} : { startAt: over.startAt }) });
  const a: Held = await r.account('shopper', p.id);
  const gold = over.serverGold ?? 100;
  if (gold > 0) {
    await r.ledger.post(a.id, p.id, () => ({
      result: undefined, entries: [{ ticketId: 'fund', accountId: a.id, profileId: p.id, source: 'level', gold, xp: 0, economyVersion: 0, bookedAt: 1 }],
      balance: { gold, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 },
    }));
  }
  const kv = memory(), f = fetchVia(r.app, a, { fail: over.fail });
  let n = 0;
  const economy = createEconomyService({
    kv, api: economyApi(over.oldBundle ? oldBundle(f) : f, a), online: over.online ?? (() => true), newRequestId: () => `req${++n}`,
    session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
  });
  await economy.refresh(p.id);
  const service = serviceWith(economy);
  S.profile = p;
  vi.mocked(toast).mockClear();
  return { r, a, p, st, economy, service, kv };
}
const rows = async (x: Awaited<ReturnType<typeof live>>, source: string) => (await x.r.ledgerRows(x.a)).filter(e => e.source === source);

describe('buyItem on a live profile', () => {
  it('leaves the stored gold alone and adds the item after the reply and the refresh', async () => {
    const x = await live();
    const result = x.service.buyItem(CAP);
    expect(result, 'expected a promise: the server answers later').toBeInstanceOf(Promise);
    expect(await result).toBe(true);
    expect(x.st.gold, 'expected no local gold change').toBe(500);
    expect(x.p.inventory).toContain(CAP);
    expect(await rows(x, 'purchase')).toHaveLength(1);
    expect(x.economy.view(x.p.id)).toMatchObject({ gold: 100 - CAP_PRICE, owned: [CAP] });
    expect(titles()).toContain(t('screens.shop.toastBought'));
  });

  it('a stale quote has its own message and books nothing', async () => {
    const x = await live({ oldBundle: true });
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.staleQuote')]);
    expect(x.p.inventory).not.toContain(CAP);
    expect(await rows(x, 'purchase')).toHaveLength(0);
  });

  it('short on the server (the cached view is ahead) says short', async () => {
    const x = await live({ serverGold: 10 });
    const cache = readEconomyCache(x.kv);
    for (const profiles of Object.values(cache.accounts)) for (const e of Object.values(profiles)) e.gold = 1000;
    writeEconomyCache(x.kv, cache);
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.toastShort')]);
  });

  it('refuses a price the cached server gold does not cover without a request', async () => {
    const x = await live({ serverGold: 10 });
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.toastShort')]);
    expect(await rows(x, 'purchase')).toHaveLength(0);
  });

  it('owned on the server: its own message, and the item is mirrored into the inventory', async () => {
    const x = await live();
    expect(await x.service.buyItem(CAP)).toBe(true);
    x.p.inventory.splice(x.p.inventory.indexOf(CAP), 1);
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles().at(-1)).toBe(t('screens.shop.toastOwned'));
    expect(x.p.inventory).toContain(CAP);
  });

  it('out of season on the server (the client clock is in season) says so', async () => {
    fakeDate(new Date(2026, 9, 26, 12));
    const x = await live({ serverGold: 500 });
    expect(await x.service.buyItem(WITCH)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.outOfSeason')]);
  });

  it('offline: needs a connection, nothing is sent, the promise is not needed', async () => {
    let online = true;
    const x = await live({ online: () => online });
    online = false;
    expect(x.service.buyItem(CAP)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    expect(await rows(x, 'purchase')).toHaveLength(0);
  });

  it('a reply lost on the way reads as offline; the next read shows the booking and the item is mirrored', async () => {
    let lose = true;
    const x = await live({ fail: (_u, m) => (lose && m === 'POST' ? 'after' : null) });
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    lose = false;
    await x.economy.refresh(x.p.id);
    expect(await x.service.buyItem(CAP)).toBe(false);
    expect(titles().at(-1)).toBe(t('screens.shop.toastOwned'));
    expect(x.p.inventory).toContain(CAP);
    expect(await rows(x, 'purchase')).toHaveLength(1);
  });

});

describe('buySet on a live profile (#1523)', () => {
  const ELF = 'elf', ELF_PARTS = cosmeticSetById(ELF)!.items;
  /** Elf parts are winter items: the client and the server clock are in season. */
  const winter = () => { fakeDate(new Date(2026, 11, 10, 12)); };

  it('sends one set command, adds the parts after the reply and the refresh, and leaves the stored gold alone', async () => {
    winter();
    const x = await live({ serverGold: 5000 });
    const result = x.service.buySet(ELF);
    expect(result, 'expected a promise: the server answers later').toBeInstanceOf(Promise);
    expect(await result).toBe(true);
    expect(x.st.gold, 'expected no local gold change').toBe(500);
    expect(x.p.inventory).toEqual(expect.arrayContaining([...ELF_PARTS]));
    expect(await rows(x, 'purchase')).toHaveLength(ELF_PARTS.length);
    expect(x.economy.view(x.p.id)?.owned).toEqual(expect.arrayContaining([...ELF_PARTS]));
    expect(titles()).toEqual([t('screens.shop.toastBought')]);
  });

  it('a stale quote has the item message and books nothing', async () => {
    winter();
    const x = await live({ serverGold: 5000, oldBundle: true });
    expect(await x.service.buySet(ELF)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.staleQuote')]);
    expect(x.p.inventory).not.toContain(ELF_PARTS[0]);
    expect(await rows(x, 'purchase')).toHaveLength(0);
  });

  it('short on the server (the cached view is ahead) says short', async () => {
    winter();
    const x = await live({ serverGold: 10 });
    const cache = readEconomyCache(x.kv);
    for (const profiles of Object.values(cache.accounts)) for (const e of Object.values(profiles)) e.gold = 5000;
    writeEconomyCache(x.kv, cache);
    expect(await x.service.buySet(ELF)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.toastShort')]);
    expect(await rows(x, 'purchase')).toHaveLength(0);
  });

  it('owned on the server: the item message, and the parts are mirrored into the inventory', async () => {
    winter();
    const x = await live({ serverGold: 5000 });
    expect(await x.service.buySet(ELF)).toBe(true);
    for (const id of ELF_PARTS) x.p.inventory.splice(x.p.inventory.indexOf(id), 1);
    const cache = readEconomyCache(x.kv);
    for (const profiles of Object.values(cache.accounts)) for (const e of Object.values(profiles)) e.owned = [];
    writeEconomyCache(x.kv, cache);
    expect(await x.service.buySet(ELF)).toBe(false);
    expect(titles().at(-1)).toBe(t('screens.shop.toastOwned'));
    expect(x.p.inventory).toEqual(expect.arrayContaining([...ELF_PARTS]));
    expect(await rows(x, 'purchase')).toHaveLength(ELF_PARTS.length);
  });

  it('out of season on the server (the client clock is in season) says so', async () => {
    winter();
    const x = await live({ serverGold: 5000, startAt: Date.UTC(2026, 6, 10, 12) });   // the server reads July
    expect(await x.service.buySet(ELF)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.outOfSeason')]);
  });

  it('offline: needs a connection, nothing is sent or queued', async () => {
    winter();
    let online = true;
    const x = await live({ serverGold: 5000, online: () => online });
    online = false;
    expect(x.service.buySet(ELF)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    expect(await rows(x, 'purchase')).toHaveLength(0);
    expect(readEconomyCommands(x.kv).entries).toEqual([]);
  });

  it('a reply lost on the way is sent again with the stored request id and books once', async () => {
    winter();
    let lose = true;
    const x = await live({ serverGold: 5000, fail: (_u, m) => (lose && m === 'POST' ? 'after' : null) });
    expect(await x.service.buySet(ELF)).toBe(false);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    const [stored] = readEconomyCommands(x.kv).entries;
    expect(stored, 'expected the request id stored before the send').toMatchObject({ kind: 'set', target: ELF });
    lose = false;
    await x.economy.refresh(x.p.id);   // the next read ends offline
    expect(await x.economy.command({ kind: 'set', profileId: x.p.id, setId: ELF })).toMatchObject({ kind: 'ok', reply: { requestId: stored!.requestId } });
    expect(await rows(x, 'purchase')).toHaveLength(ELF_PARTS.length);
  });
});

describe('local mode stays synchronous', () => {
  it('a guest (no economy) and a live: false server buy and claim as before', async () => {
    for (const dark of [true, false]) {
      const plain = serviceWith();
      const p = plain.createProfile(draft);
      const st = S.stats[p.id]!;
      st.gold = 500; st.games = 10;
      S.profile = p;
      let service = plain;
      if (dark) {
        const r = await economyRig({ economyLive: false }), a = await r.account('dark', p.id);
        const economy = createEconomyService({
          kv: memory(), api: economyApi(fetchVia(r.app, a), a), online: () => true, newRequestId: () => 'req',
          session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
        });
        await economy.refresh(p.id);
        service = serviceWith(economy);
      }
      const bought = service.buyItem(CAP);
      expect(bought, 'expected a plain boolean').toBe(true);
      expect(st.gold).toBe(500 - CAP_PRICE);
      expect(p.inventory).toContain(CAP);
      const paid = service.profileActions.claimAchievement('games');
      expect(paid, 'expected a plain number').toBe(20);
      expect(st.gold).toBe(500 - CAP_PRICE + 20);
    }
  });
});

describe('claimAchievement on a live profile', () => {
  it('books one claim per tier, advances achClaims and leaves gold alone', async () => {
    const x = await live({ stats: { games: 50 } });
    const baseline = baselineOf([{ key: `stats:${x.p.id}`, body: { games: 50 }, updatedAt: 1 }] as unknown as AccountCollection, x.p.id, 1);
    expect(await x.r.store.achievements.freezeBaseline(x.a.id, x.p.id, baseline)).toBe(true);
    const goldBefore = x.st.gold;
    const result = x.service.profileActions.claimAchievement('games');
    expect(result).toBeInstanceOf(Promise);
    expect(await result).toBe(70);
    expect(x.st.gold, 'expected no local gold change').toBe(goldBefore);
    expect(x.st.achClaims?.games).toBe(2);
    expect(await rows(x, 'achievement')).toHaveLength(2);
    expect(titles()).toContain(t('screens.ach.claimedTitle', { gold: 70 }));
  });

  it('claims only the server eligible part of higher local progress without a refusal toast', async () => {
    const x = await live({ stats: { games: 50 } });
    const baseline = baselineOf([{ key: `stats:${x.p.id}`, body: { games: 10 }, updatedAt: 1 }] as unknown as AccountCollection, x.p.id, 1);
    await x.r.store.achievements.freezeBaseline(x.a.id, x.p.id, baseline);
    expect(await x.service.profileActions.claimAchievement('games', 1)).toBe(20);
    expect(x.st.games).toBe(50);
    expect(x.st.achClaims?.games).toBe(1);
    expect(await rows(x, 'achievement')).toHaveLength(1);
    expect(titles()).toEqual([t('screens.ach.claimedTitle', { gold: 20 })]);
  });

  it('offline: needs a connection and claims nothing', async () => {
    let online = true;
    const x = await live({ stats: { games: 50 }, online: () => online });
    online = false;
    expect(x.service.profileActions.claimAchievement('games')).toBe(0);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    expect(x.st.achClaims?.games ?? 0).toBe(0);
  });
});
