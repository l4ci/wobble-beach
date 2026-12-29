import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { resimulate, type QuestState } from '@wobble/shared/match';
import type { MatchDeclared, VerifiedResult } from '@wobble/shared';
import { decodeFrames } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { questCreditOf, questDocsOf } from '../src/quest-ledger';
import type { StoredTicket } from '../src/match-store';
import { TICKETS, authDeps, fixtureOf, login, matchMs, request, resultUrl, startUrl, submissionOf } from './match-http';
import { accountHarness } from './account-saves-contract';
import { questLedgerContract } from './quest-ledger-contract';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';

// Server quests (#1345) on the memory store; the PostgreSQL half is quest-ledger.int.test.ts.
questLedgerContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

describe('server quests: the verified result of a played log', () => {
  it('carries the ball touches of the game over, which the touches quest counts', async () => {
    let now = 10_000_000;
    const { store, auth: authStore } = memoryWorld(() => now);
    const auth = authDeps(authStore, () => now), fx = fixtureOf('bot-hard-win');
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => fx.seed, sweepMs: 0 } } as AppDeps);
    closers.push(() => app.close());
    const a = await login(app, store, auth.token, 'quest-touches');
    const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
    const issued = await post(TICKETS, request(fx));
    const id = (issued.json() as { id: string }).id;
    await post(startUrl(id), {});   // a local log counts from its start mark (#2706)
    now += matchMs(fx);   // a local log is bounded by the wall time since its ticket (#1497)
    const verdict = (await post(resultUrl(id), submissionOf(fx))).json() as { status: string; result: VerifiedResult };
    const outcome = resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames: decodeFrames(fx.frames) });
    expect(verdict.result.touches).toEqual([outcome.state.stats.touches[0], outcome.state.stats.touches[1]]);
    expect(outcome.state.stats.touches[0]).toBeGreaterThan(0);
  });
});

describe('server quests: credit of one ticket', () => {
  const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
  const ticketOf = (profileId: string): StoredTicket => ({
    id: 't1', accountId: 'a', profileId, opponentAccountId: null, opponentProfileId: null, declared, opponentDeclared: null, mode: 'bot',
    rules: { mode: 'bot', custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 }, turbo: false, setsMode: 1, level: 1 },
    seed: 1, initialFrame: 0, version: 'v', status: 'settled', digest0: null, digest1: null, pending: null, reason: null, detail: null, issuedAt: 100, expiresAt: 1e9, ranked: false,
    closedAt: 200, result: null, checkpoints: [[], []], ends: [null, null], mutual: null, dueAt: null, joinedAt: null, seen: [null, null], received: [[], []],
    evidenceAt: null, diverged: null, closing: null, bracketId: null, event: null, career: null, startedAt: null,
  });
  const result = (touches?: [number, number]): VerifiedResult => ({ ticketId: 't1', mode: 'bot', version: 'v', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ...(touches ? { touches } : {}), ticks: 100, playSeconds: 2, checksum: 1 });
  const docs = (id: string) => questDocsOf([{ key: `profile:${id}`, body: profileBody(id), updatedAt: 1 }, { key: `stats:${id}`, body: statsBody(id, ZONE), updatedAt: 1 }], id);
  const touchesQuest = (s: QuestState) => s.daily.quests.find(q => q.typeId === 'D03');
  /** A profile id whose daily board holds the touches quest. */
  const pid = Array.from({ length: 300 }, (_, n) => `t${n}`).find(id => questCreditOf(null, ticketOf(id), 0, result(), docs(id), 200) && touchesQuest(questCreditOf(null, ticketOf(id), 0, result(), docs(id), 200)!.state))!;

  it('counts the touches of a result that carries them and none of one verified before it did', () => {
    expect(touchesQuest(questCreditOf(null, ticketOf(pid), 0, result([7, 30]), docs(pid), 200)!.state)!.progress).toBe(7);
    expect(touchesQuest(questCreditOf(null, ticketOf(pid), 0, result(), docs(pid), 200)!.state)!.progress).toBe(0);
  });

  // #3099: the ticket's run reaches the quest rules, so the whole run is one finished match, counted with its first one.
  it('counts a finished match for match 1 of a Bonus Run only, and the touches of each', () => {
    const run = (id: string, step: number) => { const t = ticketOf(id); return { ...t, rules: { ...t.rules, run: { v: 1 as const, step, picks: [] } } }; };
    const progress = (id: string, type: string, step: number) => questCreditOf(null, run(id, step), 0, result([7, 30]), docs(id), 200)!.state.daily.quests.find(q => q.typeId === type)?.progress;
    const finisher = Array.from({ length: 300 }, (_, n) => `t${n}`).find(id => progress(id, 'D01', 1) !== undefined)!;
    expect([1, 2, 3].map(step => progress(finisher, 'D01', step))).toEqual([1, 0, 0]);
    expect([1, 2, 3].map(step => progress(pid, 'D03', step))).toEqual([7, 7, 7]);
  });

  // #3100: the quests about the Bonus Run settle on the server: a run played, its second win, its third win; no other bot match counts.
  it.each([['D19', [1, 0, 0]], ['D20', [0, 1, 0]], ['W16', [1, 0, 0]], ['W17', [0, 0, 1]]] as const)('counts %s once per run, in the match it names', (type, counts) => {
    const at = (id: string, step?: number) => {
      const t = ticketOf(id), s = questCreditOf(null, step === undefined ? t : { ...t, rules: { ...t.rules, run: { v: 1 as const, step, picks: [] } } }, 0, result([7, 30]), docs(id), 200)!.state;
      return [...s.daily.quests, ...s.weekly.quests].find(q => q.typeId === type)?.progress;
    };
    const id = Array.from({ length: 300 }, (_, n) => `t${n}`).find(n => at(n) !== undefined)!;
    expect([1, 2, 3].map(step => at(id, step))).toEqual(counts);
    expect(at(id)).toBe(0);
  });

  // AC-4 of #2490: a seat that wears another colour of the item a wear quest names counts on the server as on the client.
  it('counts a wear quest for an item worn in another colour, as the client does', () => {
    const owned = ['cap:rot'];
    const wearing: MatchDeclared = { ...declared, loadout: { ...declared.loadout, parts: ['cap:rot'] } };
    const ownDocs = (id: string) => questDocsOf([{ key: `profile:${id}`, body: profileBody(id, owned), updatedAt: 1 }, { key: `stats:${id}`, body: statsBody(id, ZONE, owned), updatedAt: 1 }], id);
    const wearQuest = (s: QuestState) => s.daily.quests.find(q => q.typeId === 'D06' && q.params.item === 'cap');
    const credit = (id: string) => questCreditOf(null, { ...ticketOf(id), declared: wearing }, 0, result(), ownDocs(id), 200);
    const id = Array.from({ length: 600 }, (_, n) => `w${n}`).find(n => { const c = credit(n); return c && wearQuest(c.state); })!;
    const server = wearQuest(credit(id)!.state)!;
    expect(server.progress).toBe(1);
    const client = questClient.settleAll(id, [{ issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared: wearing, result: result() }], owned);
    expect(wearQuest(client.state)).toEqual(server);
  });

  it('reads the zone from the stored stats document and nothing else', () => {
    expect(docs(pid).zone).toBe(ZONE);
    expect(questDocsOf([{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 1 }], pid).zone).toBeNull();
    expect(questCreditOf(null, ticketOf(pid), 0, result(), questDocsOf(undefined, pid), 200)).toBeNull();
  });
});
