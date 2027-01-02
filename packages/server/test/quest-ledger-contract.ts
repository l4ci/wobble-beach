import { expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, weeklyEventAt, type MatchDeclared, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitInput, NewTicket, Outcome } from '../src/match-store';
import { DEFAULT_ENDINGS, encodeTrail, type SeatEnd } from '../src/match-endings';
import type { LedgerEntry } from '../src/ledger';
import { decideQuestClaim } from '../src/quest-ledger';
import type { QuestState } from '../../../src/config/quests';
import { claimQuest } from '../../../src/profile/quest-model';
import { questInventory } from '../../../src/profile/quest-inventory';
import { finishedOf, questClient, ZONE, profileBody, statsBody } from './quest-fixtures';

// Server quests (#1345) through the match store: a ticket that settles as verified credits its seats' quests exactly as the
// client's reducers do for the same period, inventory and result. Since #1408 (AC-5) a finished quest waits for its claim: the
// settlement books no quest gold, the claim books it once (source `quest`, receipt `quest:<instance id>`).
// Runs on memory (quest-ledger.test.ts) and PostgreSQL (quest-ledger.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
const V = CANONICAL_VERSION;
const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
export const ticket = (id: string, mode: MatchTicketMode, profileId: string | null, issuedAt = 100): NewTicket =>
  ({ id, profileId, declared, mode, rules: { mode, custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: V, issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS, ranked: false });
const verified = (id: string, mode: MatchTicketMode = 'bot'): VerifiedResult =>
  ({ ticketId: id, mode, version: V, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 123 });
const facts = () => ({ tick: 100, checksum: 123, evidence: { sets: [1, 0] as [number, number], score: [15, 3] as [number, number], setScores: [[15, 3]] as [number, number][] }, smashes: [1, 2] as [number, number], playSeconds: 2, lastActive: [90, 95] as [number | null, number | null] });
const lk = (n: number): string => { const b = Buffer.alloc(16); b.writeUInt32LE(n >>> 0); return b.toString('hex'); };
/** A finished online seat end that agrees with `verified` (as in the ledger contract). */
const seatEnd = (): SeatEnd => ({
  at: 200, length: 100, checksum: 123, finished: true, end: facts(), trail: encodeTrail([1030, 1060, 1090]),
  chain: Buffer.concat([1, 2, 3].map(k => Buffer.from(lk(1000 + k * 30), 'hex'))).toString('base64'), events: [],
});
export const ok = (id: string, mode: MatchTicketMode = 'bot'): Outcome => ({ ok: true, result: verified(id, mode), end: mode === 'online' ? seatEnd() : null });
export const input = (n: number, outcome: Outcome | null, now = 200): CommitInput => ({ digest: Buffer.alloc(32, n), now, serverVersion: V, outcome, length: 100, endings: DEFAULT_ENDINGS });
export const limits = 20;
const quests = (entries: LedgerEntry[]) => entries.filter(e => e.source === 'quest');
const gold = (entries: LedgerEntry[]) => entries.reduce((n, e) => n + e.gold, 0);
const boards = (s: QuestState | null) => s && { daily: s.daily, weekly: s.weekly, archived: s.archived };
/** The finished quests of a state that wait for their claim, as `[receipt, gold]`. */
const claimable = (s: QuestState | null) => finishedOf(s).map(q => [`quest:${q.id}`, q.gold] as const).sort();

export const DAY_MATCHES = ['b1', 'b2', 'b3', 'b4'];
/** The first `count` profiles whose three daily quests of 1970-01-01 the matches of `DAY_MATCHES` finish, by the client's own reducers. */
export function dayProfiles(count = 1): string[] {
  const found: string[] = [];
  for (let n = 0; n < 4000 && found.length < count; n++) {
    const id = `d${n}`;
    if (questClient.settleAll(id, dayMatches()).state.daily.quests.every(q => q.progress >= q.target)) found.push(id);
  }
  if (found.length < count) throw new Error('no profile finishes its day');
  return found;
}
export const dayMatches = () => DAY_MATCHES.map(m => ({ issuedAt: 100, settledAt: 200, mode: 'bot' as const, level: 1, declared, result: verified(m) }));

/** Fifteen won matches over every bot level and three owned colours: they finish a week without visit, Custom, event and run quests. */
const WEEK_COLORS = questInventory(null).colors.slice(0, 3);
const weekDeclared = (n: number): MatchDeclared => ({ ...declared, loadout: { ...declared.loadout, color: WEEK_COLORS[n % 3]! } });
export const WEEK_MATCHES = Array.from({ length: 15 }, (_, n) => `w${n}`);
export const weekMatches = () => WEEK_MATCHES.map((m, n) => ({ issuedAt: 100, settledAt: 200, mode: 'bot' as const, level: n % 3, declared: weekDeclared(n), result: verified(m) }));
export const weekTicket = (id: string, n: number, pid: string): NewTicket => { const t = ticket(id, 'bot', pid); return { ...t, declared: weekDeclared(n), rules: { ...t.rules, level: (n % 3) as 0 | 1 | 2 } }; };
/** The first `count` profiles whose five weekly quests of 1969-12-29 the matches of `WEEK_MATCHES` finish, by the client's own reducers. */
export function weekProfiles(count = 1): string[] {
  const found: string[] = [];
  for (let n = 0; n < 4000 && found.length < count; n++) {
    const id = `k${n}`;
    if (questClient.settleAll(id, weekMatches()).state.weekly.quests.every(q => q.progress >= q.target)) found.push(id);
  }
  if (found.length < count) throw new Error('no profile finishes its week');
  return found;
}

/** Stores the profile document and, unless `zone` is null, a stats document whose quest state pins `zone`. */
export async function withDocs(f: Harness, proof: Harness['proof'], device: string, id: string, zone: string | null = ZONE): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const docs = [{ key: `profile:${id}` as const, body: profileBody(id), updatedAt: 100 }, ...(zone ? [{ key: `stats:${id}` as const, body: statsBody(id, zone), updatedAt: 100 }] : [])];
  await f.store.accounts.select(proof, device, { local: docs, accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}

/** A save upload of the linked account whose stats document now pins `zone`, as a patched client would write it (#1385). */
async function moveZone(f: Harness, id: string, zone: string): Promise<void> {
  const revision = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
  await f.store.accounts.write(f.proof, f.device, [{ key: `profile:${id}`, body: profileBody(id), updatedAt: 200 }, { key: `stats:${id}`, body: statsBody(id, zone), updatedAt: 200 }], revision, { maxDocs: 100, maxBytes: 1_000_000 });
}

/** Always UTC+14: on the evening of a Berlin day it is already the next day there. */
const AHEAD = 'Etc/GMT-14';
const dayIn = (zone: string, at: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at);

export function questLedgerContract(name: string, make: () => Promise<Harness>): void {
  // #1385: the server pins the zone in its own quest_state row at the first assignment; a zone the client writes later is
  // ignored, so neither a claim nor a save upload can move a profile into another zone's quest period.
  contractSuite(`1385 ${name} server-owned quest zone contract`, () => {
    it('refuses a claim for the quest period of a zone other than the server\'s: the ticket credits only the pinned zone\'s quests', async () => {
      const late = questClient.midnight - 60 * 60_000; // 1970-01-01 22:00 UTC: Jan 1 in Berlin, Jan 2 at UTC+14
      expect([dayIn(ZONE, late), dayIn(AHEAD, late)]).toEqual(['1970-01-01', '1970-01-02']);
      const run = async (attack: boolean) => {
        const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
        await withDocs(f, f.proof, f.device, pid);
        expect(await f.store.quests.visit(f.proof, f.device, pid, 100)).toBe('ok'); // first assignment pins Berlin
        if (attack) await moveZone(f, pid, AHEAD);
        const claim: MatchDeclared = attack ? { ...declared, questPeriod: { daily: '1970-01-02', weekly: '1969-12-29' } } : declared;
        await f.store.matches.issue(f.proof, f.device, { ...ticket('qz', 'bot', pid, late), declared: claim }, limits);
        await f.store.matches.commit(f.proof, f.device, 'qz', input(1, ok('qz'), late + 100));
        const state = await f.store.quests.state(me, pid);
        return { state, finished: claimable(state) };
      };
      const honest = await run(false), patched = await run(true);
      expect(patched.state!.zone).toBe(ZONE);
      expect(patched.state!.daily.key).toBe('1970-01-01');
      expect(patched.finished.length).toBeGreaterThan(0);
      expect(patched.finished.filter(([receipt]) => receipt.includes('1970-01-02'))).toEqual([]);
      expect(patched).toEqual(honest);
    });

    it('keeps what a profile can claim when a save upload moves its zone: no second visit day on the same server day', async () => {
      const monday = Date.UTC(2026, 10, 16, 22, 30), pid = questClient.visitingProfile(monday);
      expect([dayIn(ZONE, monday), dayIn(AHEAD, monday)]).toEqual(['2026-11-16', '2026-11-17']);
      const run = async (attack: boolean) => {
        const f = await make(), me = f.proof.accountId;
        await withDocs(f, f.proof, f.device, pid);
        expect(await f.store.quests.visit(f.proof, f.device, pid, monday)).toBe('ok');
        if (attack) await moveZone(f, pid, AHEAD);
        expect(await f.store.quests.visit(f.proof, f.device, pid, monday + 60_000)).toBe('ok');
        const state = await f.store.quests.state(me, pid);
        return { state, finished: claimable(state) };
      };
      const honest = await run(false), patched = await run(true);
      expect(patched.state!.zone).toBe(ZONE);
      expect(patched.state!.daily.key).toBe('2026-11-16');
      expect(patched.state!.weekly.quests.find(q => q.typeId === 'W01')!.distinct).toEqual(['2026-11-16']);
      expect(patched).toEqual(honest);
    });
  });

  contractSuite(`1345 ${name} server quests contract`, () => {
    // #2587: the points quests count each Custom match. The server settles with the client's rule; one verified bot match played with
    // gravity 1.4 (a value no other standard quest accepts) finishes the points quest on both sides, and its claim books the gold.
    it('pays a points quest after a verified Custom match with a non-mild value, as the client counts it', async () => {
      const gravity = { ...custom, on: true, gravity: 1.4 };
      const match = (id: string, issuedAt = 100) => ({ issuedAt, settledAt: issuedAt + 100, mode: 'bot' as const, level: 1, declared, result: verified(id), custom: gravity });
      const finishesPoints = (id: string): boolean => questClient.settle(id, match('q1')).state.daily.quests.some(q => q.typeId === 'D02' && q.progress >= q.target);
      const pid = Array.from({ length: 400 }, (_, n) => `p${n}`).find(finishesPoints)!;
      expect(pid, 'a profile whose daily board holds a points quest the match finishes').toBeDefined();
      const f = await make(), m = f.store.matches, me = f.proof.accountId;
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, { ...ticket('q1', 'bot', pid), rules: { mode: 'bot', custom: gravity, turbo: false, setsMode: 1, level: 1 } }, limits);
      await m.commit(f.proof, f.device, 'q1', input(1, ok('q1')));
      const client = questClient.settle(pid, match('q1'));
      const state = await f.store.quests.state(me, pid);
      expect(boards(state)).toEqual(boards(client.state));
      const points = finishedOf(state).find(q => q.typeId === 'D02')!;
      expect(points).toBeDefined();
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
      const claim = await f.store.quests.claim(f.proof, f.device, { profileId: pid, questId: points.id, requestId: 'c-points', at: 300 });
      expect(claim.kind).toBe('ok');
      expect(quests(await f.store.ledger.entries(me)).map(e => [e.ticketId, e.gold])).toEqual([[`quest:${points.id}`, points.gold]]);
    });

    it('assigns a bot ticket\'s profile the client\'s quests of the issue period and credits them as the client does; the settlement pays no quest', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, ticket('q1', 'bot', pid), limits);
      await m.commit(f.proof, f.device, 'q1', input(1, ok('q1')));
      const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: verified('q1') });
      const state = await f.store.quests.state(me, pid);
      expect(boards(state)).toEqual(boards(client.state));
      expect(finishedOf(state).map(q => q.id).sort()).toEqual(client.finished);
      expect(client.gold).toBeGreaterThan(0);
      // #1408 AC-5: finished, not claimed. The balance holds the match award alone.
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
      expect((await f.store.ledger.balance(me, pid))!.gold).toBe(gold(await f.store.ledger.entries(me)));
    });

    it('credits a ticket once: repeated and concurrent commits of one ticket move its quests once', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, ticket('q2', 'bot', pid), limits);
      await Promise.all([m.commit(f.proof, f.device, 'q2', input(1, ok('q2'))), m.commit(f.proof, f.device, 'q2', input(1, ok('q2')))]);
      await m.commit(f.proof, f.device, 'q2', input(1, ok('q2')));
      const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: verified('q2') });
      expect(boards(await f.store.quests.state(me, pid))).toEqual(boards(client.state));
      // #3211: the reminders read the states of many accounts at once.
      expect(await f.store.quests.statesOf([me])).toEqual([{ accountId: me, state: await f.store.quests.state(me, pid) }]);
      expect(await f.store.quests.statesOf([])).toEqual([]);
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
      expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(1);
    });

    it('credits two tickets of one profile one after the other when they settle at the same time', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, ticket('qa', 'bot', pid), limits);
      await m.issue(f.proof, f.device, ticket('qb', 'bot', pid), limits);
      await Promise.all([m.commit(f.proof, f.device, 'qa', input(1, ok('qa'))), m.commit(f.proof, f.device, 'qb', input(2, ok('qb')))]);
      expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(2);
      const client = questClient.settleAll(pid, [{ issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: verified('qa') }, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: verified('qb') }]);
      expect(boards(await f.store.quests.state(me, pid))).toEqual(boards(client.state));
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
    });

    it('assigns nothing to a profile without a stored zone; its match award is still booked', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid, null);
      await m.issue(f.proof, f.device, ticket('q3', 'bot', pid), limits);
      await m.commit(f.proof, f.device, 'q3', input(1, ok('q3')));
      expect(await f.store.quests.state(me, pid)).toBeNull();
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
      expect((await f.store.ledger.entries(me)).filter(e => e.source === 'match')).toHaveLength(1);
    });

    it('credits both seats of an online ticket, each from its own side of the result', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      const other = await f.other(), device = await f.store.createDevice('guest-q');
      await withDocs(f, other, device, pid);
      await m.issue(f.proof, f.device, ticket('q4', 'online', pid), limits);
      await m.join(other, device, 'q4', { now: 150, clock: () => 150, version: V, serverVersion: V, profileId: pid, declared });
      await Promise.all([m.commit(f.proof, f.device, 'q4', input(1, ok('q4', 'online'))), m.commit(other, device, 'q4', input(1, ok('q4', 'online')))]);
      expect(await m.read(f.proof, f.device, 'q4')).toMatchObject({ status: 'settled' });
      for (const [account, side] of [[me, 0], [other.accountId, 1]] as const) {
        const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'online', level: 1, declared, result: verified('q4', 'online'), side });
        expect(boards(await f.store.quests.state(account, pid))).toEqual(boards(client.state));
        expect(quests(await f.store.ledger.entries(account))).toEqual([]);
      }
    });

    it('credits a match issued before midnight and settled after on the day it started', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      const before = questClient.midnight - 60_000, after = questClient.midnight + 60_000;
      await m.issue(f.proof, f.device, ticket('q5', 'bot', pid, before), limits);
      await m.commit(f.proof, f.device, 'q5', input(1, ok('q5'), after));
      const client = questClient.settle(pid, { issuedAt: before, settledAt: after, mode: 'bot', level: 1, declared, result: verified('q5') });
      expect(client.finished.length).toBeGreaterThan(0);
      expect(client.finished.every(id => id.includes(':daily:1970-01-01:') || id.includes(':weekly:'))).toBe(true);
      const state = await f.store.quests.state(me, pid);
      expect(finishedOf(state).map(q => q.id).sort()).toEqual(client.finished);
      expect(state!.daily.key).toBe('1970-01-02');
    });
  });

  // #1408 AC-5: the server books the `quest` receipt on the claim, not at settlement, and refuses a claim for a quest its own
  // state does not show as finished. A claimed quest pays once per (profile, quest, period): the receipt names all three.
  contractSuite(`1408 ${name} quest claim contract`, () => {
    const AT = 300;
    type Proof = Harness['proof'];
    const claim = (f: Harness, profileId: string, questId: string, requestId: string, at = AT, proof: Proof = f.proof, device = f.device) =>
      f.store.quests.claim(proof, device, { profileId, questId, requestId, at });
    /** A won bot ticket of `pid` issued at 100, settled at 200: the profile's finished quests, by the server's own state. */
    const won = async (f: Harness, pid: string, id = 'c1') => {
      await withDocs(f, f.proof, f.device, pid);
      await f.store.matches.issue(f.proof, f.device, ticket(id, 'bot', pid), limits);
      await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id)));
      const done = finishedOf(await f.store.quests.state(f.proof.accountId, pid));
      expect(done.length, 'finished quests').toBeGreaterThan(0);
      return done;
    };

    it('books each finished quest once at its claim with its gold; a repeat of the request id answers the same, another one is claimed', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const done = await won(f, pid), before = (await f.store.ledger.balance(me, pid))!.gold;
      for (const [n, q] of done.entries()) {
        expect(await claim(f, pid, q.id, `r${n}`)).toEqual({ kind: 'ok', claim: { requestId: `r${n}`, profileId: pid, questId: q.id, gold: q.gold, bookedAt: AT } });
      }
      const booked = quests(await f.store.ledger.entries(me));
      expect(booked.map(e => [e.ticketId, e.requestId, e.gold, e.xp]).sort()).toEqual(done.map((q, n) => [`quest:${q.id}`, `r${n}`, q.gold, 0]).sort());
      expect((await f.store.ledger.balance(me, pid))!).toMatchObject({ gold: before + gold(booked) });
      const state = await f.store.quests.state(me, pid);
      expect(finishedOf(state)).toEqual([]);
      for (const q of done) expect([state!.daily, state!.weekly].flatMap(p => p.quests).find(x => x.id === q.id)!.receipt).toBe(`quest:${q.id}`);
      // A lost reply: the same request answers the booking again. A second press is a new request and books nothing.
      expect(await claim(f, pid, done[0]!.id, 'r0', AT + 50)).toEqual({ kind: 'ok', claim: { requestId: 'r0', profileId: pid, questId: done[0]!.id, gold: done[0]!.gold, bookedAt: AT } });
      expect(await claim(f, pid, done[0]!.id, 'again')).toEqual({ kind: 'claimed' });
      // A repeated commit of the settled ticket does not reopen a claimed quest.
      await f.store.matches.commit(f.proof, f.device, 'c1', input(1, ok('c1')));
      expect(await claim(f, pid, done[0]!.id, 'again2')).toEqual({ kind: 'claimed' });
      expect(quests(await f.store.ledger.entries(me))).toHaveLength(done.length);
    });

    it('refuses a quest its own state does not show as finished, also when the uploaded client state says it is; nothing is booked', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      await won(f, pid);
      const state = (await f.store.quests.state(me, pid))!;
      const open = [...state.daily.quests, ...state.weekly.quests].find(q => q.progress < q.target)!;
      expect(open, 'an unfinished quest').toBeDefined();
      // The client's own stats document claims the quest is done; the server never reads it for progress.
      const forged: QuestState = JSON.parse(JSON.stringify(state)) as QuestState;
      for (const q of [...forged.daily.quests, ...forged.weekly.quests]) q.progress = q.target;
      const revision = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
      await f.store.accounts.write(f.proof, f.device, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 250 }, { key: `stats:${pid}`, body: { ...(statsBody(pid, ZONE) as object), quests: forged }, updatedAt: 250 }], revision, { maxDocs: 100, maxBytes: 1_000_000 });
      const balance = await f.store.ledger.balance(me, pid);
      expect(await claim(f, pid, open.id, 'u1')).toEqual({ kind: 'unfinished' });
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
      expect(await f.store.ledger.balance(me, pid)).toEqual(balance);
      expect(await f.store.quests.state(me, pid)).toEqual(state);
    });

    it('refuses a profile the account does not hold, a quest the state does not hold and a request id used for another quest', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const done = await won(f, pid);
      expect(await claim(f, 'nobody', done[0]!.id.replace(pid, 'nobody'), 'x1')).toEqual({ kind: 'unknown-profile' });
      expect(await claim(f, pid, `${pid}:daily:1970-01-01:Y`, 'x2')).toEqual({ kind: 'unknown-quest' });
      // A profile the account holds whose quests the server never assigned.
      const revision = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
      await f.store.accounts.write(f.proof, f.device, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 250 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 250 }, { key: 'profile:fresh', body: profileBody('fresh'), updatedAt: 250 }], revision, { maxDocs: 100, maxBytes: 1_000_000 });
      expect(await claim(f, 'fresh', 'fresh:daily:1970-01-01:A', 'x3')).toEqual({ kind: 'unknown-quest' });
      // Another account's profile of the same id: its own state, not this one's.
      const other = await f.other(), device = await f.store.createDevice('guest-claim');
      await withDocs(f, other, device, pid);
      expect(await claim(f, pid, done[0]!.id, 'x4', AT, other, device)).toEqual({ kind: 'unknown-quest' });
      expect(await claim(f, pid, done[0]!.id, 'x5')).toMatchObject({ kind: 'ok' });
      if (done[1]) expect(await claim(f, pid, done[1].id, 'x5')).toEqual({ kind: 'request-reused' });
      expect(await claim(f, pid, `${pid}:daily:1970-01-01:Z`, 'x5')).toEqual({ kind: 'request-reused' });
      expect(quests(await f.store.ledger.entries(me))).toHaveLength(1);
      expect(quests(await f.store.ledger.entries(other.accountId))).toEqual([]);
    });

    it('pays nothing for a daily quest that was not claimed before its reset (AC-4: it is lost)', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const daily = (await won(f, pid)).filter(q => q.id.includes(':daily:'));
      expect(daily.length, 'a finished daily quest').toBeGreaterThan(0);
      for (const [n, q] of daily.entries()) expect(await claim(f, pid, q.id, `late${n}`, questClient.midnight + 60_000)).toEqual({ kind: 'unknown-quest' });
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
    });

    // 30 gold for all three daily quests (#3256) and 200 for all five weekly ones (#3320), claimed as a quest is (slot `Z`), once per
    // period and profile. `late` is just after the period's reset, `next` the key of the period that starts there.
    const play = async (f: Harness, tickets: NewTicket[]) => {
      for (const [n, t] of tickets.entries()) {
        await f.store.matches.issue(f.proof, f.device, t, limits);
        await f.store.matches.commit(f.proof, f.device, t.id, input(n + 1, ok(t.id)));
      }
    };
    for (const { issue, kind, BONUS, key, next, late, profiles, matches, tickets } of [
      { issue: 3256, kind: 'daily', BONUS: 30, key: '1970-01-01', next: '1970-01-02', late: questClient.midnight + 60_000, profiles: dayProfiles, matches: dayMatches,
        tickets: (pid: string, tag = '') => DAY_MATCHES.map(id => ticket(tag + id, 'bot', pid)) },
      { issue: 3320, kind: 'weekly', BONUS: 200, key: '1969-12-29', next: '1970-01-05', late: questClient.midnight + 3 * 86_400_000 + 60_000, profiles: weekProfiles, matches: weekMatches,
        tickets: (pid: string, tag = '') => WEEK_MATCHES.map((id, n) => weekTicket(tag + id, n, pid)) },
    ] as const) {
      const bonusOf = (pid: string, of: string = key) => `${pid}:${kind}:${of}:Z`;
      const bonusRows = async (f: Harness, pid: string) => quests(await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === `quest:${bonusOf(pid)}`);

      it(`${issue} ${kind}: refuses the bonus before every quest is done and books nothing`, async () => {
        const f = await make(), pid = profiles()[0]!;
        await withDocs(f, f.proof, f.device, pid);
        expect(await f.store.quests.visit(f.proof, f.device, pid, 100)).toBe('ok');
        expect(await claim(f, pid, bonusOf(pid), 'early')).toEqual({ kind: 'unfinished' });
        expect(await bonusRows(f, pid)).toEqual([]);
      });

      it(`${issue} ${kind}: pays the bonus once: a repeated request answers the booking, every other request is claimed, also after later matches`, async () => {
        const f = await make(), me = f.proof.accountId, pid = profiles()[0]!;
        await withDocs(f, f.proof, f.device, pid);
        await play(f, tickets(pid));
        const before = (await f.store.ledger.balance(me, pid))!.gold;
        const booked = { kind: 'ok', claim: { requestId: 'bonus', profileId: pid, questId: bonusOf(pid), gold: BONUS, bookedAt: AT } };
        // The quests need no claim first: the bonus is for finishing them.
        expect(await claim(f, pid, bonusOf(pid), 'bonus')).toEqual(booked);
        expect((await f.store.ledger.balance(me, pid))!.gold).toBe(before + BONUS);
        expect((await f.store.quests.state(me, pid))![kind].bonus).toBe(`quest:${bonusOf(pid)}`);
        expect(await claim(f, pid, bonusOf(pid), 'bonus', AT + 50)).toEqual(booked);
        expect(await claim(f, pid, bonusOf(pid), 'double')).toEqual({ kind: 'claimed' });
        await play(f, tickets(pid, 'again-').slice(0, 1));
        expect(await claim(f, pid, bonusOf(pid), 'later')).toEqual({ kind: 'claimed' });
        expect((await bonusRows(f, pid)).map(e => [e.gold, e.xp, e.requestId])).toEqual([[BONUS, 0, 'bonus']]);
        // Parity: the client's reducers, run on the same matches, claim the same bonus and leave the same list.
        const client = claimQuest(questClient.settleAll(pid, matches()).state, bonusOf(pid), AT);
        expect(client.gold).toBe(BONUS);
        expect((await f.store.quests.state(me, pid))![kind]).toEqual(client.state[kind]);
      });

      it(`${issue} ${kind}: books one of two concurrent bonus claims of two devices`, async () => {
        const f = await make(), pid = profiles()[0]!;
        await withDocs(f, f.proof, f.device, pid);
        await play(f, tickets(pid));
        const second = await f.store.createDevice('device-two');
        const revision = (await f.store.accounts.read(f.proof, second)).account!.revision;
        await f.store.accounts.select(f.proof, second, { local: [], accountRevision: revision, deviceRevision: 0, choice: 'account' }, { maxDocs: 100, maxBytes: 1_000_000 });
        const kinds = (await Promise.all([claim(f, pid, bonusOf(pid), 'one'), claim(f, pid, bonusOf(pid), 'two', AT, f.proof, second)])).map(r => r.kind).sort();
        expect(kinds).toEqual(['claimed', 'ok']);
        expect(await bonusRows(f, pid)).toHaveLength(1);
      });

      it(`${issue} ${kind}: pays each profile of one account its own bonus, once; a request id of one profile does not serve the other`, async () => {
        const f = await make(), me = f.proof.accountId, [one, two] = profiles(2) as [string, string];
        const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
        const docs = [one, two].flatMap(id => [{ key: `profile:${id}` as const, body: profileBody(id), updatedAt: 100 }, { key: `stats:${id}` as const, body: statsBody(id, ZONE), updatedAt: 100 }]);
        await f.store.accounts.select(f.proof, f.device, { local: docs, accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
        await play(f, tickets(one));
        expect(await claim(f, two, bonusOf(two), 'other-early')).not.toMatchObject({ kind: 'ok' });
        await play(f, tickets(two, 'two-'));
        expect(await claim(f, one, bonusOf(one), 'first')).toMatchObject({ kind: 'ok' });
        expect(await claim(f, two, bonusOf(two), 'first')).toEqual({ kind: 'request-reused' });
        expect(await claim(f, two, bonusOf(two), 'second')).toMatchObject({ kind: 'ok', claim: { profileId: two, gold: BONUS } });
        expect(await claim(f, two, bonusOf(one), 'cross')).toEqual({ kind: 'unknown-quest' });
        expect((await bonusRows(f, one)).map(e => e.profileId)).toEqual([one]);
        expect((await bonusRows(f, two)).map(e => e.profileId)).toEqual([two]);
        expect(quests(await f.store.ledger.entries(me))).toHaveLength(2);
      });

      it(`${issue} ${kind}: does not pay the bonus again after a save upload that knows nothing of it`, async () => {
        const f = await make(), pid = profiles()[0]!;
        await withDocs(f, f.proof, f.device, pid);
        await play(f, tickets(pid));
        expect(await claim(f, pid, bonusOf(pid), 'first')).toMatchObject({ kind: 'ok' });
        const revision = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
        await f.store.accounts.write(f.proof, f.device, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 250 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 250 }], revision, { maxDocs: 100, maxBytes: 1_000_000 });
        expect(await claim(f, pid, bonusOf(pid), 'second')).toEqual({ kind: 'claimed' });
        expect(await bonusRows(f, pid)).toHaveLength(1);
      });

      it(`${issue} ${kind}: pays no bonus of a past period; a lost answer is still answered after the reset`, async () => {
        const f = await make(), pid = profiles()[0]!;
        await withDocs(f, f.proof, f.device, pid);
        await play(f, tickets(pid));
        expect(await claim(f, pid, bonusOf(pid), 'late', late)).toEqual({ kind: 'unknown-quest' });
        expect(await bonusRows(f, pid)).toEqual([]);
        expect(await claim(f, pid, bonusOf(pid), 'intime')).toMatchObject({ kind: 'ok' });
        expect(await claim(f, pid, bonusOf(pid), 'intime', late)).toMatchObject({ kind: 'ok', claim: { bookedAt: AT } });
        // The new period has its own bonus, which waits for its own quests.
        expect(await f.store.quests.visit(f.proof, f.device, pid, late)).toBe('ok');
        expect(await claim(f, pid, bonusOf(pid, next), 'next', late)).toEqual({ kind: 'unfinished' });
        expect(await bonusRows(f, pid)).toHaveLength(1);
      });
    }

    it('3320 pays no bonus for a week of the old two slots', async () => {
      const pid = weekProfiles()[0]!, state = questClient.settleAll(pid, weekMatches()).state, id = `${pid}:weekly:1969-12-29:Z`;
      const ask = (s: QuestState) => decideQuestClaim({ profileId: pid, questId: id, requestId: 'r', at: AT }, { prior: null, holdsProfile: true, state: s, booked: false }).result.kind;
      expect(ask(state)).toBe('ok');
      expect(ask({ ...state, weekly: { ...state.weekly, quests: state.weekly.quests.filter(q => q.slot === 'R' || q.slot === 'V') } })).toBe('unknown-quest');
    });

    it('books one of two concurrent claims of one quest', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const [q] = await won(f, pid);
      const kinds = (await Promise.all([claim(f, pid, q!.id, 'k1'), claim(f, pid, q!.id, 'k2')])).map(r => r.kind).sort();
      expect(kinds).toEqual(['claimed', 'ok']);
      expect(quests(await f.store.ledger.entries(me))).toHaveLength(1);
    });
  });

  // #1586 tracer: a W15 quest the server drew for the running event, counted from an admitted event ticket, paid by one claim.
  contractSuite(`1586 ${name} event quest contract`, () => {
    /** Wednesday 2026-11-25 12:00 UTC (13:00 in Berlin): the event of the week of 2026-11-23 runs until Monday 00:00 UTC. */
    const WED = Date.UTC(2026, 10, 25, 12), EVENT = weeklyEventAt(WED);
    const playlist = { kind: 'event' as const, catalogVersion: 2 as const, weekId: EVENT.weekId, eventId: EVENT.eventId };
    const eventTicket = (id: string, pid: string, event: typeof playlist | null = playlist): NewTicket =>
      ({ ...ticket(id, 'bot', pid, WED), rules: { mode: 'bot', custom: { ...EVENT.rules }, turbo: false, setsMode: 1, level: 0 }, event } as NewTicket);
    const claim = (f: Harness, pid: string, questId: string, requestId: string, at: number) => f.store.quests.claim(f.proof, f.device, { profileId: pid, questId, requestId, at });
    const w15 = (s: QuestState | null) => s?.weekly.quests.find(q => q.typeId === 'W15');
    /** Issues and commits one bot ticket per id, a minute apart; `event` null: the same rules without the admitted event. */
    async function play(f: Harness, pid: string, ids: string[], event: typeof playlist | null = playlist): Promise<void> {
      for (const [n, id] of ids.entries()) {
        await f.store.matches.issue(f.proof, f.device, eventTicket(id, pid, event), limits);
        await f.store.matches.commit(f.proof, f.device, id, input(n + 1, ok(id), WED + (n + 1) * 60_000));
      }
    }

    it('draws W15 for the event, counts the admitted event ticket and books its 150 gold once at the claim after three matches', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.eventProfile(WED);
      await withDocs(f, f.proof, f.device, pid);
      await play(f, pid, ['ev1a', 'ev1b']);
      expect(w15(await f.store.quests.state(me, pid))).toMatchObject({ progress: 2, target: 3 });
      expect(await claim(f, pid, w15(await f.store.quests.state(me, pid))!.id, 'w0', WED + 150_000)).not.toMatchObject({ kind: 'ok' });
      await play(f, pid, ['ev1c']);
      const q = w15(await f.store.quests.state(me, pid));
      expect(q, 'the server drew W15').toBeDefined();
      expect(q).toMatchObject({ progress: 3, target: 3, gold: 150, params: { eventWeek: EVENT.weekId, eventId: EVENT.eventId } });
      expect(await claim(f, pid, q!.id, 'w1', WED + 240_000)).toEqual({ kind: 'ok', claim: { requestId: 'w1', profileId: pid, questId: q!.id, gold: 150, bookedAt: WED + 240_000 } });
      expect(await claim(f, pid, q!.id, 'w2', WED + 300_000)).toEqual({ kind: 'claimed' });
      expect(quests(await f.store.ledger.entries(me)).map(e => [e.ticketId, e.gold])).toEqual([[`quest:${q!.id}`, 150]]);
    });

    it('does not count a ticket without the event, though it carries the same rules', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.eventProfile(WED);
      await withDocs(f, f.proof, f.device, pid);
      await play(f, pid, ['ev2a', 'ev2b', 'ev2c'], null);
      const q = w15(await f.store.quests.state(me, pid));
      expect(q, 'the server drew W15').toBeDefined();
      expect(q!.progress).toBe(0);
    });

    it('refuses the claim once the event ended, also while the week runs on in a zone west of UTC', async () => {
      const f = await make(), me = f.proof.accountId, pid = questClient.eventProfile(WED);
      const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
      await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, 'America/New_York'), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
      await play(f, pid, ['ev3a', 'ev3b', 'ev3c']);
      const q = w15(await f.store.quests.state(me, pid));
      expect(q, 'the server drew W15').toBeDefined();
      expect(q!.progress).toBe(3);
      // Monday 02:00 UTC: Sunday 21:00 in New York, the same quest week; the event ended at 00:00 UTC.
      expect(await claim(f, pid, q!.id, 'late', EVENT.endsAt + 2 * 3_600_000)).toEqual({ kind: 'unknown-quest' });
      expect(quests(await f.store.ledger.entries(me))).toEqual([]);
    });
  });
}
