import { expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchDeclared, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitInput, NewTicket, Outcome } from '../src/match-store';
import { DEFAULT_ENDINGS, encodeTrail, type SeatEnd } from '../src/match-endings';
import type { LedgerEntry } from '../src/ledger';
import type { QuestState } from '../../../src/config/quests';
import { questClient, ZONE, profileBody, statsBody } from './quest-fixtures';

// Server quests (#1345) through the match store: a ticket that settles as verified credits its seats' quests exactly as the
// client's reducers do for the same period, inventory and result, and books each completed quest's gold once (source `quest`).
// Runs on memory (quest-ledger.test.ts) and PostgreSQL (quest-ledger.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
const V = CANONICAL_VERSION;
const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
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

/** Stores the profile document and, unless `zone` is null, a stats document whose quest state pins `zone`. */
async function withDocs(f: Harness, proof: Harness['proof'], device: string, id: string, zone: string | null = ZONE): Promise<void> {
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
        return { state: await f.store.quests.state(me, pid), paid: quests(await f.store.ledger.entries(me)).map(e => [e.ticketId, e.gold]).sort() };
      };
      const honest = await run(false), patched = await run(true);
      expect(patched.state!.zone).toBe(ZONE);
      expect(patched.state!.daily.key).toBe('1970-01-01');
      expect(patched.paid.length).toBeGreaterThan(0);
      expect(patched.paid.filter(([receipt]) => String(receipt).includes('1970-01-02'))).toEqual([]);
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
        return { state: await f.store.quests.state(me, pid), paid: quests(await f.store.ledger.entries(me)).map(e => [e.ticketId, e.gold]).sort() };
      };
      const honest = await run(false), patched = await run(true);
      expect(patched.state!.zone).toBe(ZONE);
      expect(patched.state!.daily.key).toBe('2026-11-16');
      expect(patched.state!.weekly.quests.find(q => q.typeId === 'W01')!.distinct).toEqual(['2026-11-16']);
      expect(patched).toEqual(honest);
    });
  });

  contractSuite(`1345 ${name} server quests contract`, () => {
    it('assigns a bot ticket\'s profile the client\'s quests of the issue period and credits and pays them as the client does', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, ticket('q1', 'bot', pid), limits);
      await m.commit(f.proof, f.device, 'q1', input(1, ok('q1')));
      const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: verified('q1') });
      expect(boards(await f.store.quests.state(me, pid))).toEqual(boards(client.state));
      const paid = quests(await f.store.ledger.entries(me));
      expect(paid.map(e => e.ticketId).sort()).toEqual(client.receipts.sort());
      expect(gold(paid)).toBe(client.gold);
      expect(client.gold).toBeGreaterThan(0);
      // The balance holds the match award and the quest gold.
      expect((await f.store.ledger.balance(me, pid))!.gold).toBe(gold(await f.store.ledger.entries(me)));
    });

    it('pays a quest once: repeated and concurrent commits of one ticket book no second quest entry', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      await m.issue(f.proof, f.device, ticket('q2', 'bot', pid), limits);
      await Promise.all([m.commit(f.proof, f.device, 'q2', input(1, ok('q2'))), m.commit(f.proof, f.device, 'q2', input(1, ok('q2')))]);
      await m.commit(f.proof, f.device, 'q2', input(1, ok('q2')));
      const paid = quests(await f.store.ledger.entries(me));
      expect(paid.length).toBeGreaterThan(0);
      expect(new Set(paid.map(e => e.ticketId)).size).toBe(paid.length);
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
      expect(gold(quests(await f.store.ledger.entries(me)))).toBe(client.gold);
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
      await m.join(other, device, 'q4', { now: 150, version: V, serverVersion: V, profileId: pid, declared });
      await Promise.all([m.commit(f.proof, f.device, 'q4', input(1, ok('q4', 'online'))), m.commit(other, device, 'q4', input(1, ok('q4', 'online')))]);
      expect(await m.read(f.proof, f.device, 'q4')).toMatchObject({ status: 'settled' });
      for (const [account, side] of [[me, 0], [other.accountId, 1]] as const) {
        const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'online', level: 1, declared, result: verified('q4', 'online'), side });
        expect(boards(await f.store.quests.state(account, pid))).toEqual(boards(client.state));
        expect(gold(quests(await f.store.ledger.entries(account)))).toBe(client.gold);
      }
    });

    it('credits a match issued before midnight and settled after on the day it started', async () => {
      const f = await make(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
      await withDocs(f, f.proof, f.device, pid);
      const before = questClient.midnight - 60_000, after = questClient.midnight + 60_000;
      await m.issue(f.proof, f.device, ticket('q5', 'bot', pid, before), limits);
      await m.commit(f.proof, f.device, 'q5', input(1, ok('q5'), after));
      const client = questClient.settle(pid, { issuedAt: before, settledAt: after, mode: 'bot', level: 1, declared, result: verified('q5') });
      expect(client.receipts.length).toBeGreaterThan(0);
      expect(client.receipts.every(r => r.includes(':daily:1970-01-01:') || r.includes(':weekly:'))).toBe(true);
      expect(quests(await f.store.ledger.entries(me)).map(e => e.ticketId).sort()).toEqual(client.receipts.sort());
      expect((await f.store.quests.state(me, pid))!.daily.key).toBe('1970-01-02');
    });
  });
}
