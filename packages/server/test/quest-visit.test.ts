import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { authDeps, login, type Account } from './match-http';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';
import { activateQuests } from '../../../src/profile/quest-model';
import { questEventAt } from '../../../src/profile/quest-catalogue';
import { questInventory } from '../../../src/profile/quest-inventory';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import type { QuestState } from '../../../src/config/quests';

// The W01 visit quest on the server (#1345): only the server's own visit event, at server time in the stored zone, counts a day.
const DAY = 86_400_000;
/** Monday 2026-11-16 10:00 UTC: a full week ahead, so W01 can be drawn with any target. */
const MONDAY = Date.UTC(2026, 10, 16, 10);
const w01 = (s: QuestState | null) => s?.weekly.quests.find(q => q.typeId === 'W01');
const pid = questClient.visitingProfile(MONDAY);

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

async function setup() {
  let now = MONDAY;
  const store = memoryStore(() => now), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled: true, now: () => now, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const a = await login(app, store, auth.token, 'quest-visit');
  const id = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  /** Stores the profile and a stats document; `clientState` replaces the quest state the client wrote (zone, progress). */
  const addDocs = async (clientState?: QuestState) => {
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const stats = statsBody(pid, ZONE) as Record<string, unknown>;
    const docs = [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: now }, { key: `stats:${pid}`, body: clientState ? { ...stats, quests: clientState } : stats, updatedAt: now }];
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
  };
  const visit = (as: Account | null, profileId = pid) => app.inject({ method: 'POST', url: ROUTES.questVisit.path,
    headers: { ...(as?.headers ?? {}), 'content-type': 'application/json' }, payload: JSON.stringify({ profileId }) });
  return { app, store, a, id, addDocs, visit, advance: (ms: number) => { now += ms; } };
}

describe('server quests: the visit event', () => {
  it('counts each server day once for W01; at the target it waits for its claim, which pays it once (#1408)', async () => {
    const r = await setup();
    await r.addDocs();
    expect((await r.visit(r.a)).statusCode).toBe(204);
    expect((await r.visit(r.a)).statusCode).toBe(204);
    expect(w01(await r.store.quests.state(r.id, pid))!.progress).toBe(1);
    r.advance(DAY);
    await r.visit(r.a);
    expect(w01(await r.store.quests.state(r.id, pid))!.progress).toBe(2);
    const target = w01(await r.store.quests.state(r.id, pid))!.target;
    for (let d = 2; d < target + 2; d++) { r.advance(DAY); await r.visit(r.a); }
    const done = w01(await r.store.quests.state(r.id, pid))!;
    expect(done.progress).toBe(target);
    expect(done.receipt).toBeUndefined();
    expect((await r.store.ledger.entries(r.id)).filter(e => e.source === 'quest')).toEqual([]);
    const claim = (requestId: string) => r.app.inject({ method: 'POST', url: ROUTES.questClaim.path, headers: { ...r.a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ profileId: pid, questId: done.id, requestId }) });
    expect((await claim('w1')).json()).toEqual({ requestId: 'w1', profileId: pid, questId: done.id, gold: done.gold });
    expect([(await claim('w2')).statusCode, w01(await r.store.quests.state(r.id, pid))!.receipt]).toEqual([409, `quest:${done.id}`]);
    const paid = (await r.store.ledger.entries(r.id)).filter(e => e.source === 'quest');
    expect(paid).toEqual([expect.objectContaining({ ticketId: `quest:${done.id}`, requestId: 'w1', gold: done.gold })]);
    expect((await r.store.ledger.balance(r.id, pid))!.gold).toBe(done.gold);
  });

  it('ignores the W01 progress the client stored', async () => {
    const r = await setup();
    const inventory = questInventory(decodeProfiles(JSON.stringify([profileBody(pid)]), null, () => pid).profiles[0]!);
    let client = activateQuests(undefined, { profileId: pid, now: MONDAY, zone: ZONE, inventory, intentional: true, event: questEventAt(MONDAY) }).state;
    for (let d = 1; d < 4; d++) client = activateQuests(client, { profileId: pid, now: MONDAY + d * DAY, zone: ZONE, inventory, intentional: true, event: questEventAt(MONDAY + d * DAY) }).state;
    expect(w01(client)!.progress).toBeGreaterThan(1);
    await r.addDocs(client);
    await r.visit(r.a);
    expect(w01(await r.store.quests.state(r.id, pid))!.progress).toBe(1);
  });

  it('refuses a request without a session and a profile the account does not hold', async () => {
    const r = await setup();
    await r.addDocs();
    expect((await r.visit(null)).statusCode).toBe(401);
    expect((await r.visit(r.a, 'nobody')).statusCode).toBe(400);
    expect(await r.store.quests.state(r.id, pid)).toBeNull();
  });
});
