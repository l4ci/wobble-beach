import { afterEach, describe, expect, it, vi } from 'vitest';

// #1346 slice 4: the quest claim of a live profile goes to the server; the client only stores the receipt, never the gold.
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/ui/screens/shop', () => ({ itemLabel: (id: string) => id }));
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, hasGamepadApi: true }) }));
vi.mock('../../../src/game/skins', async orig => ({ ...(await orig<typeof import('../../../src/game/skins')>()), assignMenuSkins: vi.fn() }));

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
import { createEconomyService } from '../../../src/app/economy-service';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { toast } from '../../../src/ui/components/toast';
import { t } from '../../../src/i18n';
import { economyApi, economyRig, fetchVia } from './economy-rig';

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
      quests: { activateQuestProfile: vi.fn(), settleQuestMatch: vi.fn(), quests: { claim } },
      ...(economy ? { economy: { live: (id: string) => economy.live(id), mode: (id: string) => economy.mode(id), command: economy.command, view: () => null } } : {}),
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
    expect(c.claim).toHaveBeenCalledWith(pid, x.q.id, { unpaid: true });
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
