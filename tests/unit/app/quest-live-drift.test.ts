import { describe, expect, it } from 'vitest';
import { ROUTES, type MatchTicket, type MatchVerdict } from '@wobble/shared/protocol';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { activateQuests } from '../../../src/profile/quest-model';
import { questInventory } from '../../../src/profile/quest-inventory';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import { encodeStats } from '../../../src/storage/stats-codec';
import { createQuestService } from '../../../src/app/quest-service';
import { createEconomyService } from '../../../src/app/economy-service';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { questResultOf } from '../../../packages/server/src/quest-ledger';
import { ZONE, profileBody } from '../../../packages/server/test/quest-fixtures';
import { resultUrl } from '../../../packages/server/test/match-http';
import { economyApi, economyRig, fetchVia, type Held } from './economy-rig';

// #1549 AC-1: the opening (#1539) took over the save's gold, XP and claimed quests, but not the progress of unclaimed ones. The
// server keeps counting from its own shadow state, so a quest the client shows finished after one more live match is refused.
/** Thursday 2026-11-19 10:00 UTC: the quest period the shared ticket fixtures declare. */
const THURSDAY = Date.UTC(2026, 10, 19, 10);
const PID = 'p1';
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const inventory = questInventory(decodeProfiles(JSON.stringify([profileBody(PID)]), null, () => PID).profiles[0]!);
const current = (s: QuestState): QuestInstance[] => [...s.daily.quests, ...s.weekly.quests];

type Rig = Awaited<ReturnType<typeof economyRig>>;
/** `name` signed in with the one profile `PID`, its stats document holding `quests`: what the client stored before the switch. */
async function holder(r: Rig, name: string, quests: QuestState): Promise<Held> {
  const a = await r.signIn(name);
  const id = ((await r.app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  const read = await r.app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const st = newProfileStats();
  st.quests = quests;
  const docs = [{ key: `profile:${PID}`, body: profileBody(PID), updatedAt: r.now() }, { key: `stats:${PID}`, body: JSON.parse(encodeStats(st)) as unknown, updatedAt: r.now() }];
  const sel = await r.app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
    payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
  expect(sel.statusCode).toBe(200);
  return { ...a, id };
}
/** One recorded bot match of `a` on a server ticket, uploaded and verified: the server credits its quests. */
async function play(r: Rig, a: Held): Promise<{ ticket: MatchTicket; verdict: Extract<MatchVerdict, { status: 'accepted' }> }> {
  const t = await r.ticketAndLog(a, PID);
  const res = await r.app.inject({ method: 'POST', url: resultUrl(t.ticket.id), headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ ...t.submission, version: t.version }) });
  expect(res.statusCode, res.body).toBe(200);
  return { ticket: t.ticket, verdict: res.json() as Extract<MatchVerdict, { status: 'accepted' }> };
}

describe('1549 quest progress after the opening', () => {
  it('AC-1: the client finishes a quest the opening left at its save progress; the server refuses its claim as unfinished', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY, openLater: true });
    const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    // A probe account learns what one recorded match moves on the server, before the switch (shadow).
    const probe = await holder(r, 'probe', fresh);
    await play(r, probe);
    const moved = current((await r.store.quests.state(probe.id, PID))!).find(q => q.progress > 0 && q.progress < q.target);
    expect(moved, 'expected a quest one recorded match moves but does not finish').toBeDefined();
    const step = moved!.progress;

    // The player's save: that quest one match short of its target, unclaimed. The server never saw that play (no ticket).
    const saved = structuredClone(fresh);
    const questId = moved!.id;
    current(saved).find(q => q.id === questId)!.progress = moved!.target - step;
    const a = await holder(r, 'player', saved);
    expect((await r.store.cutover.open(r.now())).opened).toBeGreaterThan(0);

    // The client's quest service on the saved stats, as the browser runs it.
    const stats = newProfileStats();
    stats.quests = structuredClone(saved);
    const quests = createQuestService({
      getStats: id => (id === PID ? stats : undefined), inventory: () => inventory, activeProfileId: () => PID, now: r.now, zone: () => ZONE,
      saveStats: async () => ({ ok: true }), schedule: () => () => undefined, reportSave: () => undefined,
    });
    await quests.activate(PID, true);

    // One more live match: ticketed, verified and credited on the server; settled by the client.
    const { ticket, verdict } = await play(r, a);
    quests.start([{ matchId: ticket.id, profileId: PID, side: 0, rules: { mode: 'bot', custom: { ...ticket.rules.custom }, turbo: ticket.rules.turbo, setsMode: ticket.rules.setsMode } as never, loadout: { color: '', items: [], ball: '' }, botLevel: ticket.rules.level }]);
    await quests.settle(questResultOf(verdict.result));

    const shown = current(quests.view(PID).state!).find(q => q.id === questId)!;
    expect([shown.progress >= shown.target, shown.receipt], 'expected the client to show the quest finished and unclaimed').toEqual([true, undefined]);
    const server = current((await r.store.quests.state(a.id, PID))!).find(q => q.id === questId)!;
    expect(server.progress, 'expected the server to count only the live match').toBe(step);

    let n = 0;
    const economy = createEconomyService({
      kv: memory(), api: economyApi(fetchVia(r.app, a), a), online: () => true, newRequestId: () => `req${++n}`,
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
    });
    await economy.refresh(PID);
    expect(economy.live(PID)).toBe(true);
    expect(await economy.command({ kind: 'quest', profileId: PID, questId })).toEqual({ kind: 'refused', error: 'unfinished' });
  });
});
