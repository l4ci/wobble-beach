import { createHash, randomBytes } from 'node:crypto';
import { afterEach, expect, it, vi, type MockInstance } from 'vitest';
import { newProfileStats, type AccountCollection } from '@wobble/shared';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import type { AuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import type { LedgerBalance, LedgerEntry } from '../src/ledger';
import type { DocStore } from '../src/store';
import type { CutoverEpoch } from '../src/economy-cutover';
import { contractSuite } from './contract-guard';

/**
 * #1347 T2 (#1516): while the economy is live (ECONOMY_LIVE and an open epoch), every account-save write path stores the
 * server's view of the protected fields. Not live: everything as before, replies say `economy: 'shadow'`. The server view of
 * profile A is funded through the ledger here; T1's opening feeds the same reads.
 */
export interface FenceStores { store: DocStore; auth: AuthStore; fund(accountId: string, profileId: string, entries: LedgerEntry[], balance: LedgerBalance): Promise<void> }

const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const OPEN: CutoverEpoch = { epoch: 1, openedAt: 50, closedAt: null, boundaryId: 0 };
type App = Awaited<ReturnType<typeof buildApp>>;

export function economyFenceContract(name: string, make: () => Promise<FenceStores>): void {
const apps: App[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });

async function fixture() {
  const { store, auth, fund } = await make();
  let token = '';
  const base = { store, hashSecret: hash, newSecret: () => randomBytes(32).toString('hex'),
    auth: { store: auth, policy: loadAuthPolicy({}), mailer: { async sendSignOutCode(){},async sendLogin(_email: string, link: string) { token = link.split('=')[1]!.split('&')[0]!; } } } } satisfies AppDeps;
  let stub: MockInstance | undefined;
  /** `epoch` stubs `store.cutover.epoch` for every app of this fixture; `'real'` reads the epoch T1 opened (`store.cutover.open`). */
  const appWith = async (live: boolean, epoch: CutoverEpoch | null | 'real' = OPEN): Promise<App> => {
    stub?.mockRestore(); stub = epoch === 'real' ? undefined : vi.spyOn(store.cutover, 'epoch').mockResolvedValue(epoch);
    store.economy.economyLive = live;
    const app = await testApp({ ...base, matches: { enabled: true, sweepMs: 0 } });
    apps.push(app); return app;
  };
  const first = await appWith(false);
  const requested = await first.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: 'p@example.com' } });
  const login = await first.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: String(requested.headers['set-cookie']).split(';')[0] }, payload: { token } });
  await store.createDevice(hash('device'));
  const headers = { origin, cookie: String(login.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': login.json().csrfToken as string, authorization: 'Bearer device' };
  const accountId = login.json().accountId as string;
  /** Server view of profile A: gold 1234 (1280 match + 20 achievement - 66 purchase), xp 5678, the bought swirl ball, achievement `games` tier 2. */
  const fundA = (xp = 5678) => {
    const e = (o: Partial<LedgerEntry>): LedgerEntry => ({ ticketId: null, accountId, profileId: 'A', source: 'match', gold: 0, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: 60, ...o });
    return fund(accountId, 'A', [
      e({ ticketId: 't1', gold: 1280, xp }),
      e({ ticketId: 'achievement:games:2', requestId: 'r-ach', source: 'achievement', gold: 20 }),
      e({ requestId: 'r-buy', itemId: 'ball:swirl', source: 'purchase', gold: -66 }),
    ], { gold: 1234, xp, goldEarned: 1300, rewardStreak: 2, rewardLevel: 3 });
  };
  return { store, appWith, headers, accountId, fundA };
}

const docs = (id: string, stats: object, inventory: string[] = ['ball:logo', 'ball:white']): AccountCollection => [
  { key: `profile:${id}`, body: { id, name: id, ball: 'ball:logo', ballEquipmentVersion: 2, inventory }, updatedAt: 0 },
  { key: `stats:${id}`, body: { ...newProfileStats(), ...stats }, updatedAt: 0 },
];
const doc = (c: AccountCollection, key: string) => c.find(d => d.key === key)!.body as Record<string, unknown>;
const select = (app: App, headers: Record<string, string>, local: AccountCollection, choice: 'local' | 'account' = 'local', accountRevision = 0, prefix = '/v4') =>
  app.inject({ method: 'POST', url: `${prefix}/account/saves/select`, headers, payload: { local, accountRevision, deviceRevision: 0, choice } });
const write = (app: App, headers: Record<string, string>, collection: AccountCollection, revision: number, prefix = '/v4') =>
  app.inject({ method: 'PUT', url: `${prefix}/account/saves`, headers, payload: { collection, revision } });

contractSuite(`1516 ${name} economy fence while live`, () => {
  it('2165 imports a guest first-win receipt and protects it against later removal', async () => {
    const f = await fixture(), app = await f.appWith(true);
    const selected = await select(app, f.headers, docs('G', { firstWinGold: true }));
    expect(selected.statusCode).toBe(200);
    expect(doc(selected.json().collection as AccountCollection, 'stats:G').firstWinGold).toBe(true);
    const written = await write(app, f.headers, docs('G', { games: 1 }), 1);
    expect(written.statusCode).toBe(200);
    expect(doc(written.json().collection as AccountCollection, 'stats:G').firstWinGold).toBe(true);
  });

  it('2165 an imported receipt survives omitted and tombstoned stats documents', async () => {
    const f = await fixture(), app = await f.appWith(true);
    expect((await select(app, f.headers, docs('G', { firstWinGold: true }))).statusCode).toBe(200);
    const omitted = await write(app, f.headers, docs('G', {}).filter(d => !d.key.startsWith('stats:')), 1);
    expect(omitted.statusCode).toBe(200);
    expect((omitted.json().collection as AccountCollection).some(d => d.key === 'stats:G')).toBe(false);
    expect(await f.store.ledger.firstWinPaid(f.accountId, 'G')).toBe(true);
    const tombstoned = await write(app, f.headers, docs('G', {}).map(d => d.key.startsWith('stats:') ? { ...d, body: null } : d), omitted.json().revision as number);
    expect(tombstoned.statusCode).toBe(200);
    expect((tombstoned.json().collection as AccountCollection).find(d => d.key === 'stats:G')?.body).toBeNull();
    expect(await f.store.ledger.firstWinPaid(f.accountId, 'G')).toBe(true);
    const restored = await write(app, f.headers, docs('G', {}), tombstoned.json().revision as number);
    expect(doc(restored.json().collection as AccountCollection, 'stats:G').firstWinGold).toBe(true);
  });

  it('2165 a normal save cannot forge a first-win receipt', async () => {
    const f = await fixture(), app = await f.appWith(true);
    expect((await select(app, f.headers, docs('G', {}))).statusCode).toBe(200);
    const written = await write(app, f.headers, docs('G', { firstWinGold: true, games: 1 }), 1);
    expect(written.statusCode).toBe(200);
    expect(doc(written.json().collection as AccountCollection, 'stats:G').firstWinGold).toBeUndefined();
  });

  it('1865 fences worn parts and head shapes to owned or free items on select and write', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    const sent = docs('A', {}, ['headband:gold', 'cap:gold', 'monocle']);
    const profile = sent[0]!.body as Record<string, unknown>;
    profile.skin = { id: 'plain', parts: ['headband:gold', 'cap:gold', 'monocle'] };
    const selected = await select(app, f.headers, sent);
    expect(selected.statusCode).toBe(200);
    expect(doc(selected.json().collection as AccountCollection, 'profile:A').skin).toEqual({ id: 'bumps', parts: ['headband:gold'] });
    const written = await write(app, f.headers, sent, 1);
    expect(written.statusCode).toBe(200);
    expect(doc(written.json().collection as AccountCollection, 'profile:A').skin).toEqual({ id: 'bumps', parts: ['headband:gold'] });
  });

  it.each([[10, 'cap:gold'], [15, 'wizard:gold'], [20, 'crown:gold']] as const)('2324 keeps an old level-%i hat owned and equipped through select and write', async (level, id) => {
    const f = await fixture(); await f.fundA(100 * (level - 1) ** 2); const app = await f.appWith(true);
    expect((await f.store.ledger.profileEconomy(f.accountId, 'A')).xp).toBe(100 * (level - 1) ** 2);
    const sent = docs('A', {}, [id]);
    (sent[0]!.body as Record<string, unknown>).skin = { id: 'bumps', parts: [id] };
    const selected = await select(app, f.headers, sent);
    expect(selected.statusCode).toBe(200);
    const written = await write(app, f.headers, sent, selected.json().revision as number);
    expect(written.statusCode).toBe(200);
    for (const response of [selected, written]) {
      expect(doc(response.json().collection as AccountCollection, 'stats:A').xp).toBe(100 * (level - 1) ** 2);
      const p = doc(response.json().collection as AccountCollection, 'profile:A');
      expect(p.inventory).toEqual(expect.arrayContaining([id]));
      expect(p.skin).toEqual({ id: 'bumps', parts: [id] });
    }
  });

  it('1865 leaves shadow equipment intact and keeps owned paid equipment after opening', async () => {
    const f = await fixture(), shadow = await f.appWith(false);
    const sent = docs('A', {}, ['plain', 'monocle']);
    (sent[0]!.body as Record<string, unknown>).skin = { id: 'plain', parts: ['monocle'] };
    const selected = await select(shadow, f.headers, sent);
    expect(selected.statusCode).toBe(200);
    expect(doc(selected.json().collection as AccountCollection, 'profile:A').skin).toEqual({ id: 'plain', parts: ['monocle'] });
    await f.store.cutover.open(100);
    const live = await f.appWith(true, 'real');
    const written = await write(live, f.headers, sent, 1);
    expect(written.statusCode).toBe(200);
    expect(doc(written.json().collection as AccountCollection, 'profile:A').skin).toEqual({ id: 'plain', parts: ['monocle'] });
  });

  it('1865 refuses a second local select from the linked device without raising careerStep', async () => {
    const f = await fixture(); const app = await f.appWith(true);
    expect((await select(app, f.headers, docs('G', { careerStep: 5 }))).statusCode).toBe(200);
    const again = await select(app, f.headers, docs('G', { careerStep: 9 }), 'local', 1);
    expect(again.statusCode).toBe(400);
    expect(again.json()).toEqual({ error: 'invalid-choice' });
    const read = (await app.inject({ url: '/v4/account/saves', headers: f.headers })).json();
    expect(read.account.revision).toBe(1);
    expect(doc(read.account.collection as AccountCollection, 'stats:G').careerStep).toBe(5);
  });

  it('a /v4 select and write of gold 999999 store the server view of every protected field and keep the rest as sent', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    const gold = (res: { json(): unknown }) => doc((res.json() as { collection: AccountCollection }).collection, 'stats:A').gold;
    const sel = await select(app, f.headers, docs('A', { gold: 999999, goldEarned: 999999, xp: 40 }));
    expect(gold(sel)).toBe(1234);
    const res = await write(app, f.headers, docs('A', { gold: 999999, goldEarned: 999999, xp: 9000, games: 4, rewardStreak: 50, rewardLevel: 9, achClaims: { wins: 9 } }), 1);
    expect(res.statusCode).toBe(200);
    const reply = res.json() as { collection: AccountCollection; revision: number; economy: string };
    expect(gold(res)).toBe(1234);
    expect(doc(reply.collection, 'stats:A')).toMatchObject({ xp: 5678, goldEarned: 1300, rewardStreak: 2, rewardLevel: 3, achClaims: { games: 2 }, games: 4 });
    expect(doc(reply.collection, 'profile:A').inventory).toContain('ball:swirl');
    expect(reply.economy).toBe('live');
    const read = (await app.inject({ url: '/v4/account/saves', headers: f.headers })).json() as { account: { collection: AccountCollection } };
    expect(doc(read.account.collection, 'stats:A').gold).toBe(1234);
  });

  it('select local stores the fresh economy for a guest profile with no server view: no guest gold, no guest items', async () => {
    const f = await fixture(); const app = await f.appWith(true);
    const res = await select(app, f.headers, docs('G', { gold: 500, goldEarned: 500, xp: 300, games: 7 }, ['ball:logo', 'ball:white', 'ball:swirl']));
    expect(res.statusCode).toBe(200);
    const reply = res.json() as { collection: AccountCollection; economy: string };
    expect(reply.economy).toBe('live');
    expect(doc(reply.collection, 'stats:G')).toMatchObject({ gold: 0, xp: 0, games: 7 });
    expect(doc(reply.collection, 'profile:G').inventory).not.toContain('ball:swirl');
  });

  it('an absent goldEarned, rewardStreak, rewardLevel or achClaims stays absent when its view is the default', async () => {
    const f = await fixture(); const app = await f.appWith(true);
    const reply = (await select(app, f.headers, docs('G', { games: 1 }))).json() as { collection: AccountCollection };
    const stats = doc(reply.collection, 'stats:G');
    for (const k of ['goldEarned', 'rewardStreak', 'rewardLevel', 'achClaims', 'careerStep']) expect(stats, k).not.toHaveProperty(k);
  });

  it('1725 save choice keeps the higher career step of a kept local save; a write never raises or lowers it', async () => {
    const f = await fixture(); const app = await f.appWith(true);
    const step = (res: { json(): unknown }) => doc((res.json() as { collection: AccountCollection }).collection, 'stats:G').careerStep;
    const sel = await select(app, f.headers, docs('G', { games: 3, careerStep: 5 }));
    expect(sel.statusCode).toBe(200);
    expect(step(sel)).toBe(5);
    expect(step(await write(app, f.headers, docs('G', { games: 4, careerStep: 9 }), 1))).toBe(5);
    expect(step(await write(app, f.headers, docs('G', { games: 5, careerStep: 2 }), 2))).toBe(5);
    expect(step(await write(app, f.headers, docs('G', { games: 6 }), 3))).toBe(5);
  });

  it('select account fences the stored account save written before the switch', async () => {
    const f = await fixture(); await f.fundA();
    const dark = await f.appWith(false);
    expect((await select(dark, f.headers, docs('A', { gold: 777, goldEarned: 777 }))).json()).toMatchObject({ revision: 1, economy: 'shadow' });
    const live = await f.appWith(true);
    const res = await live.inject({ method: 'POST', url: '/v4/account/saves/select', headers: f.headers, payload: { local: docs('A', { gold: 5 }), accountRevision: 1, deviceRevision: 0, choice: 'account' } });
    expect(res.statusCode).toBe(200);
    expect(doc((res.json() as { collection: AccountCollection }).collection, 'stats:A').gold).toBe(1234);
  });

  it('a write whose fenced result equals the stored save keeps the revision: two identical fenced writes leave one revision', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    expect((await select(app, f.headers, docs('A', { gold: 10, goldEarned: 10 }))).json()).toMatchObject({ revision: 1 });
    const sent = docs('A', { gold: 999999, goldEarned: 999999, games: 4 });
    const first = await write(app, f.headers, sent, 1);
    expect(first.json()).toMatchObject({ revision: 2, economy: 'live' });
    // The client's own gold differs again, the fenced result does not: nothing new to store.
    const again = await write(app, f.headers, docs('A', { gold: 5, goldEarned: 5, games: 4 }), 2);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ revision: 2, economy: 'live' });
    expect((again.json() as { collection: AccountCollection }).collection).toEqual((first.json() as { collection: AccountCollection }).collection);
    const read = (await app.inject({ url: '/v4/account/saves', headers: f.headers })).json() as { account: { revision: number } };
    expect(read.account.revision).toBe(2);
  });

  it('with the epoch T1 really opened, a write stores the opening the stored save gave, not the gold it sends', async () => {
    const f = await fixture();
    const dark = await f.appWith(false);
    expect((await select(dark, f.headers, docs('A', { gold: 500, goldEarned: 600, xp: 40 }, ['ball:logo', 'ball:white', 'ball:swirl']))).json()).toMatchObject({ revision: 1 });
    expect(await f.store.cutover.open(100)).toMatchObject({ epoch: 1, opened: 1 });
    const app = await f.appWith(true, 'real');
    const res = await write(app, f.headers, docs('A', { gold: 999999, goldEarned: 999999, xp: 9000, games: 3 }), 1);
    expect(res.statusCode).toBe(200);
    const reply = res.json() as { collection: AccountCollection; economy: string };
    expect(reply.economy).toBe('live');
    expect(doc(reply.collection, 'stats:A')).toMatchObject({ gold: 500, goldEarned: 600, xp: 40, games: 3 });
    expect(doc(reply.collection, 'profile:A').inventory).toContain('ball:swirl');
  });

  // #1529 option (b): the client grants the milestone cosmetics itself; the fence keeps a sent one whose level the server XP reached.
  it('a sent milestone item for a level the server XP reached is kept; one above it and a non-milestone item are dropped', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    // Server XP 5678 is level 8: headband:gold (level 5) reached, cap:gold (level 10) not; ball:swirl is booked, ball:disco is not.
    const sent = docs('A', { games: 4 }, ['ball:logo', 'ball:white', 'headband:gold', 'cap:gold', 'ball:disco']);
    const res = await write(app, f.headers, sent, (await select(app, f.headers, docs('A', {}))).json().revision as number);
    expect(res.statusCode).toBe(200);
    const inventory = doc((res.json() as { collection: AccountCollection }).collection, 'profile:A').inventory;
    expect(inventory).toContain('headband:gold');
    expect(inventory).toContain('ball:swirl');
    expect(inventory).not.toContain('cap:gold');
    expect(inventory).not.toContain('ball:disco');
  });

  it('a worn milestone item granted after the opening stays owned and equipped after a live write', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    const revision = (await select(app, f.headers, docs('A', {}))).json().revision as number;
    const [profile, stats] = docs('A', { games: 5 }, ['ball:logo', 'ball:white', 'headband:gold']);
    const worn = { ...profile!, body: { ...(profile!.body as object), skin: { id: 'bumps', parts: ['headband:gold'] } } };
    const res = await write(app, f.headers, [worn, stats!], revision);
    expect(res.statusCode).toBe(200);
    const stored = doc((res.json() as { collection: AccountCollection }).collection, 'profile:A');
    expect(stored.inventory).toContain('headband:gold');
    expect(stored.skin).toMatchObject({ parts: ['headband:gold'] });
  });

  it('plausibility and growth checks see the fenced document: protected values as sent are ignored, other fields are still checked', async () => {
    const f = await fixture(); await f.fundA(); const app = await f.appWith(true);
    // gold above goldEarned and a jump past the daily growth limit, both only in protected fields: fenced, not refused.
    expect((await select(app, f.headers, docs('A', { gold: 3_000_000, goldEarned: 0, xp: 3_000_000 }))).statusCode).toBe(200);
    expect((await write(app, f.headers, docs('A', { gold: 900_000, goldEarned: 0 }), 1)).statusCode).toBe(200);
    expect((await write(app, f.headers, docs('A', { games: 20_000_000 }), 2)).statusCode).toBe(400);
  });
});

contractSuite(`1516 ${name} not live: saves behave as /v3 does today`, () => {
  it('read and changed poll replies carry economy like write and select; an unchanged poll stays bare', async () => {
    const f = await fixture();
    for (const [live, economy] of [[false, 'shadow'], [true, 'live']] as const) {
      const app = await f.appWith(live);
      const read = await app.inject({ url: '/v4/account/saves', headers: f.headers });
      expect(read.statusCode).toBe(200); expect(read.json(), `read live=${live}`).toMatchObject({ economy });
      const poll = await app.inject({ url: '/v4/account/saves/poll?account=none&device=99&linked=0', headers: f.headers });
      expect(poll.json(), `poll live=${live}`).toMatchObject({ economy });
      const known = read.json() as { account: { revision: number } | null; device: { revision: number; linked: boolean } };
      const same = await app.inject({ url: `/v4/account/saves/poll?account=${known.account?.revision ?? 'none'}&device=${known.device.revision}&linked=${known.device.linked ? 1 : 0}`, headers: f.headers });
      expect(same.json()).toEqual({ unchanged: true });
    }
  });

  it('select account while not live reads no stored save beyond the store\'s own', async () => {
    const f = await fixture(); const app = await f.appWith(false);
    await select(app, f.headers, docs('A', { gold: 7, goldEarned: 7 }));
    const read = vi.spyOn(f.store.accounts, 'read');
    const res = await select(app, f.headers, docs('A', { gold: 5, goldEarned: 5 }), 'account', 1);
    expect(res.json()).toMatchObject({ revision: 2, economy: 'shadow' });
    expect(read).not.toHaveBeenCalled();
  });

  for (const [name, live, epoch] of [['env unset', false, OPEN], ['env set, no open epoch', true, null]] as const) {
    it(`${name}: /v3 and /v4 store protected fields as sent and reply economy shadow`, async () => {
      const f = await fixture(); await f.fundA(); const app = await f.appWith(live, epoch);
      const sel = await select(app, f.headers, docs('A', { gold: 10, goldEarned: 10 }), 'local', 0, '/v3');
      expect(sel.statusCode).toBe(200); expect(sel.json()).toMatchObject({ revision: 1, economy: 'shadow' });
      for (const [prefix, revision, gold] of [['/v3', 1, 20], ['/v4', 2, 30]] as const) {
        const res = await write(app, f.headers, docs('A', { gold, goldEarned: 40 }), revision, prefix);
        expect(res.statusCode, prefix).toBe(200);
        const reply = res.json() as { collection: AccountCollection; economy: string };
        expect(reply.economy).toBe('shadow'); expect(doc(reply.collection, 'stats:A').gold).toBe(gold);
      }
    });
  }
});
}
