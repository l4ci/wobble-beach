import { afterEach, describe, expect, it, vi } from 'vitest';

// #1346 slice 4: the quest claim of a live profile goes to the server; the client only stores the receipt, never the gold.

import { ROUTES } from '@wobble/shared/protocol';
import type { QuestState } from '../../../src/config/quests';
import { ZONE, profileBody, questClient, statsBody } from '../../../packages/server/test/quest-fixtures';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { activateQuests } from '../../../src/profile/quest-model';
import { createEconomyService } from '../../../src/app/economy-service';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { fakeProfileUi } from './support/profile-ui';

const ui = fakeProfileUi(), toast = ui.toast;
import { t } from '../../../src/i18n';
import { economyApi, economyRig, fetchVia } from './economy-rig';
import { economyPortOf } from './support/economy-port';

const DAY = 86_400_000;
/** Monday 2026-11-16 10:00 UTC: a full week ahead, so the W01 visit quest can be drawn with any target. */
const MONDAY = Date.UTC(2026, 10, 16, 10);
const pid = questClient.visitingProfile(MONDAY);
const w01 = (s: QuestState | null) => s!.weekly.quests.find(q => q.typeId === 'W01')!;
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const titles = () => vi.mocked(toast).mock.calls.map(([c]) => (typeof c === 'string' ? c : c.title));
afterEach(() => { vi.mocked(toast).mockClear(); });

/** A live account whose profile `pid` holds a W01 quest finished by the server's own visits. */
async function rig(over: { online?: () => boolean } = {}) {
  const r = await economyRig({ economyLive: true, startAt: MONDAY });
  const a = await r.signIn('quester');
  const id = ((await r.app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  const read = await r.app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const docs = [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: MONDAY }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: MONDAY }];
  const sel = await r.app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
    payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
  expect(sel.statusCode).toBe(200);
  const visit = () => r.app.inject({ method: 'POST', url: ROUTES.questVisit.path, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ profileId: pid }) });
  expect((await visit()).statusCode).toBe(204);
  const target = w01(await r.store.quests.state(id, pid)).target;
  for (let d = 1; d < target; d++) { r.advance(DAY); expect((await visit()).statusCode).toBe(204); }
  const q = w01(await r.store.quests.state(id, pid));
  const held = { ...a, id, headers: a.headers } as typeof a & { id: string };
  let n = 0;
  const economy = createEconomyService({
    kv: memory(), api: economyApi(fetchVia(r.app, held as never), held as never), online: over.online ?? (() => true), newRequestId: () => `req${++n}`,
    session: () => ({ accountId: id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
  });
  await economy.refresh(pid);
  expect(economy.live(pid)).toBe(true);
  return { r, id, q, economy };
}

describe('quest claim command', () => {
  it('books once per request id and answers the booked gold', async () => {
    const { r, id, q, economy } = await rig();
    const res = await economy.command({ kind: 'quest', profileId: pid, questId: q.id });
    expect(res).toMatchObject({ kind: 'ok', reply: { questId: q.id, gold: q.gold } });
    expect((await r.ledgerRows({ id } as never)).filter(e => e.source === 'quest')).toHaveLength(1);
    expect(await economy.command({ kind: 'quest', profileId: pid, questId: q.id })).toEqual({ kind: 'refused', error: 'claimed' });
    expect((await r.ledgerRows({ id } as never)).filter(e => e.source === 'quest')).toHaveLength(1);
  });
});

describe('claimQuest on a live profile', () => {
  const service = (economy: Awaited<ReturnType<typeof rig>>['economy'] | null) => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
    const persistence = createPersistence({ app, repo, deviceRepo: repo });
    const claim = vi.fn(async (_p: string, _i: string, _o?: { unpaid?: boolean }) => 5);
    const svc = createProfileService({
      host: { app, repo, applyColors: vi.fn(), twoHumans: () => G.twoHumans(app) },
      persistence: { reportSave: persistence.reportSave, saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf },
      quests: { activateQuestProfile: vi.fn(), settleQuestMatch: vi.fn(), settleQuestGiveUp: vi.fn(), settleQuestDeparture: vi.fn(), quests: { claim } },
      ui,
      economy: economyPortOf({ S: app.session, persistence, claimQuest: claim, server: economy }),
    });
    const p = svc.createProfile({ name: 'Q', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof svc.createProfile>[0]);
    // The server knows the profile by `pid`: give the client profile that id.
    app.session.stats[pid] = app.session.stats[p.id]!; delete app.session.stats[p.id]; p.id = pid;
    app.session.profile = p;
    vi.mocked(toast).mockClear();
    return { svc, claim, stats: app.session.stats[pid]! };
  };

  it('asks the server, stores the claim unpaid and resolves the booked gold; a repeat books nothing', async () => {
    const x = await rig(), c = service(x.economy);
    c.stats.gold = 100;
    expect(await c.svc.claimQuest(pid, x.q.id)).toBe(x.q.gold);
    expect(c.claim).toHaveBeenCalledWith(pid, x.q.id, { unpaid: true, booked: x.q.gold });
    expect(c.stats.gold, 'expected gold 100').toBe(100);
    expect((await x.r.ledgerRows({ id: x.id } as never)).filter(e => e.source === 'quest')).toHaveLength(1);
    expect(await c.svc.claimQuest(pid, x.q.id)).toBe(0);
    expect((await x.r.ledgerRows({ id: x.id } as never)).filter(e => e.source === 'quest')).toHaveLength(1);
  });

  it('1549 AC-3: a refused claim says why in its own text; unfinished does not ask to try again', async () => {
    const x = await rig(), c = service(x.economy);
    const open = (await x.r.store.quests.state(x.id, pid))!.daily.quests.find(q => q.progress < q.target)!;
    expect(await c.svc.claimQuest(pid, open.id)).toBe(0);
    expect(await c.svc.claimQuest(pid, `${pid}:daily:2026-11-15:A`)).toBe(0);
    expect(titles()).toEqual([t('quests.refused.unfinished'), t('quests.refused.ended')]);
    expect(t('quests.refused.unfinished')).not.toMatch(/again/i);
    expect(c.claim).not.toHaveBeenCalled();
  });

  it('offline: needs a connection, nothing is claimed or stored', async () => {
    let online = true;
    const x = await rig({ online: () => online }), c = service(x.economy);
    online = false;
    expect(await c.svc.claimQuest(pid, x.q.id)).toBe(0);
    expect(titles()).toEqual([t('screens.shop.needsConnection')]);
    expect(c.claim).not.toHaveBeenCalled();
  });

  it('a profile without a live economy claims as before', async () => {
    const c = service(null);
    expect(await c.svc.claimQuest(pid, 'x')).toBe(5);
    expect(c.claim).toHaveBeenCalledWith(pid, 'x');
  });
});

// #3256, #3320: a bonus of a live profile, and every end of a claim without a booking, against a scripted server.
describe.each([['daily', 30], ['weekly', 200]] as const)('claim of the %s bonus on a live profile', (kind, gold) => {
  const board = (paid: boolean): QuestState => {
    const state = (statsBody(pid, 'UTC') as { quests: QuestState }).quests;
    const s = activateQuests(state, { profileId: pid, now: MONDAY, zone: 'UTC', inventory: { colors: [], items: [], balls: [] } }, { claim: true }).state;
    for (const q of s[kind].quests) {
      q.progress = q.target;
      // The codec wants one entry per counted day, colour or level.
      if (q.typeId === 'W01') q.distinct = Array.from({ length: q.target }, (_, n) => `2026-11-${16 + n}`);
      if (q.typeId === 'W02' || q.typeId === 'W03') q.distinct = ['0', '1', '2'].slice(0, q.target);
    }
    if (paid) s[kind].bonus = `quest:${questId}`;
    return s;
  };
  const questId = `${pid}:${kind}:2026-11-16:Z`;
  /** A server whose bonus another device may have taken; `claim` answers each claim request in turn. */
  async function scripted(claim: (() => Promise<{ status: number; body?: unknown }> | { status: number; body?: unknown })[]) {
    let paid = false, reads = 0, claims = 0;
    const api = {
      async send(route: { path: string }) {
        const answer = async () => {
          if (route.path === ROUTES.accountEconomy.path) { reads++; return { status: 200, body: { live: true, gold: paid ? gold : 0, xp: 0, owned: [], revision: paid ? 1 : 0, quests: board(paid) } }; }
          if (route.path === ROUTES.questClaim.path) { claims++; paid = true; return claim.shift()!(); }
          return { status: 204, body: null };
        };
        const res = await answer();
        return { kind: res.status >= 200 && res.status < 300 ? 'ok' : 'error', status: res.status, body: res.body, retryAfterMs: null };
      },
    } as unknown as Parameters<typeof createEconomyService>[0]['api'];
    let n = 0;
    const economy = createEconomyService({
      kv: memory(), api, online: () => true, newRequestId: () => `r${++n}`, now: () => MONDAY, zone: () => 'UTC',
      session: () => ({ accountId: 'a', csrfToken: 'c' }), changed: () => undefined, pending: () => 0,
    });
    await economy.refresh(pid);
    return { economy, reads: () => reads, claims: () => claims };
  }
  const send = (x: Awaited<ReturnType<typeof scripted>>) => x.economy.command({ kind: 'quest', profileId: pid, questId });
  const ok = () => ({ status: 200, body: { requestId: 'r1', profileId: pid, questId, gold } });
  const refusal = (status: number, error: string) => () => ({ status, body: { error } });
  const bonusOf = (x: Awaited<ReturnType<typeof scripted>>) => x.economy.quests(pid)![kind].bonus;

  it('ok: books, then shows the receipt of the server', async () => {
    const x = await scripted([ok]);
    expect(await send(x)).toMatchObject({ kind: 'ok', reply: { gold } });
    expect(bonusOf(x)).toBe(`quest:${questId}`);
  });
  it.each(['claimed', 'unknown-quest'])('%s: reads the economy once, without another claim', async error => {
    const x = await scripted([refusal(409, error)]), before = x.reads();
    expect(await send(x)).toEqual({ kind: 'refused', error });
    expect([x.reads() - before, x.claims()]).toEqual([1, 1]);
    expect(bonusOf(x)).toBe(`quest:${questId}`);
  });
  it('429 and 5xx: no read and no second claim', async () => {
    for (const status of [429, 503]) {
      const x = await scripted([refusal(status, 'busy')]), before = x.reads();
      expect(await send(x)).toEqual({ kind: 'failed' });
      expect([x.reads() - before, x.claims()]).toEqual([0, 1]);
    }
  });
  it('a lost answer: the next press sends the same request id and gets the booking', async () => {
    const x = await scripted([() => ({ status: 0 }), ok]);
    expect(await send(x)).toEqual({ kind: 'offline' });
    await x.economy.refresh(pid);
    expect(await send(x)).toMatchObject({ kind: 'ok', reply: { requestId: 'r1' } });
  });
  it('busy: a second claim while one is on its way sends nothing', async () => {
    let answer!: (v: { status: number; body: unknown }) => void;
    const x = await scripted([() => new Promise(resolve => { answer = resolve; })]);
    const first = send(x);
    expect(await send(x)).toEqual({ kind: 'busy' });
    await vi.waitFor(() => expect(x.claims()).toBe(1));
    answer(ok());
    expect((await first).kind).toBe('ok');
    expect(x.claims()).toBe(1);
  });
});

