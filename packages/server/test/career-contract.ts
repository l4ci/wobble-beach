import { expect, it } from 'vitest';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import type { VerifiedResult } from '@wobble/shared';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { Outcome } from '../src/match-store';
import { input, limits, ok, ticket } from './ledger-contract';

// The career ladder on the server (#1725): admission against the profile's step, the server's step, and the first-win gold
// booked once per opponent (receipt `career:<id>`), only while the economy is live. Runs on memory (ledger.test.ts) and
// PostgreSQL (ledger.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** The economy switch as the store reads it on every closing; a test flips it to switch the economy on. */
export interface EconomySwitch { economyLive: boolean }
/** `make`: a fresh store whose match store reads `economy`, with an open epoch when `epoch`. */
export type MakeCareer = (economy: EconomySwitch, epoch?: boolean) => Promise<Harness>;

const [O0, O1, O2, O3] = CAREER_OPPONENTS as [typeof CAREER_OPPONENTS[0], typeof CAREER_OPPONENTS[0], typeof CAREER_OPPONENTS[0], typeof CAREER_OPPONENTS[0]];
const profile = (id: string) => ({ id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] });
/** Stores profile p1, with `careerStep` in its stats document when given (the save choice of a kept local save). */
async function withStep(f: Harness, careerStep?: number): Promise<void> {
  const read = await f.store.accounts.read(f.proof, f.device);
  const local = [{ key: 'profile:p1' as const, body: profile('p1'), updatedAt: 100 }, ...(careerStep === undefined ? [] : [{ key: 'stats:p1' as const, body: { careerStep }, updatedAt: 100 }])];
  const lim = { maxDocs: 100, maxBytes: 1_000_000 };
  if (read.account) await f.store.accounts.write(f.proof, f.device, local, read.account.revision, lim);
  else await f.store.accounts.select(f.proof, f.device, { local, accountRevision: 0, deviceRevision: read.device.revision, choice: 'local' }, lim);
}
const lost = (id: string): Outcome => { const o = ok(id) as Extract<Outcome, { ok: true }>; return { ...o, result: { ...o.result!, winner: 1 } }; };
const afk = (id: string): Outcome => { const o = ok(id) as Extract<Outcome, { ok: true }>; return { ...o, result: { ...o.result!, ending: 'afk' } as VerifiedResult }; };

export function careerContract(name: string, make: MakeCareer): void {
  contractSuite(`1725 ${name} career contract`, () => {
    let serial = 0;
    /** Issues a career ticket of p1 against `opponentId`; the store's answer. */
    const issue = (f: Harness, opponentId: string, id = `c${++serial}`) => f.store.matches.issue(f.proof, f.device, { ...ticket(id, 'bot', 'p1'), career: opponentId }, limits);
    /** Issues and closes a career ticket with `outcome` (default: a verified win); its id. */
    const play = async (f: Harness, opponentId: string, outcome: (id: string) => Outcome | null = ok, over: Partial<Parameters<typeof input>[2]> = {}): Promise<string> => {
      const id = `c${++serial}`;
      expect(await issue(f, opponentId, id)).toMatchObject({ kind: 'ok', ticket: { career: { id: opponentId } } });
      await f.store.matches.commit(f.proof, f.device, id, input(1, outcome(id), over));
      return id;
    };
    const careerRows = async (f: Harness) => (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'career');
    const step = (f: Harness) => f.store.matches.careerStep(f.proof.accountId, 'p1');

    it('admits the next and beaten opponents, refuses a locked one, and marks only the next one', async () => {
      const f = await make({ economyLive: true });
      await withStep(f, 2);
      expect(await issue(f, O0.id)).toMatchObject({ kind: 'ok', ticket: { career: { id: O0.id, next: false } } });
      expect(await issue(f, O2.id)).toMatchObject({ kind: 'ok', ticket: { career: { id: O2.id, next: true } } });
      expect(await issue(f, O3.id)).toEqual({ kind: 'career-locked' });
    });

    it('a verified win over the next opponent raises the step and books its first-win gold once under the receipt', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      const before = (await f.store.ledger.profileEconomy(f.proof.accountId, 'p1')).gold;
      const id = await play(f, O0.id);
      expect(await step(f)).toBe(1);
      const rows = await careerRows(f);
      expect(rows).toEqual([expect.objectContaining({ ticketId: `career:${O0.id}`, profileId: 'p1', source: 'career', gold: O0.firstWinGold, xp: 0, economyVersion: ECONOMY_VERSION })]);
      const match = (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === id).reduce((n, e) => n + e.gold, 0);
      expect((await f.store.ledger.profileEconomy(f.proof.accountId, 'p1')).gold).toBe(before + match + O0.firstWinGold + 100);
      expect((await f.store.ledger.balance(f.proof.accountId, 'p1'))?.goldEarned).toBeGreaterThanOrEqual(O0.firstWinGold);
    });

    it('a second verified win over the same opponent books only the match reward', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      await play(f, O0.id);
      const replay = await play(f, O0.id);
      expect(await careerRows(f)).toHaveLength(1);
      expect((await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === replay).map(e => e.source)).toContain('match');
      expect(await step(f)).toBe(1);
    });

    it('two verified wins over the same next opponent that close at the same time book its gold once', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      const a = `c${++serial}`, b = `c${++serial}`;
      for (const id of [a, b]) expect(await issue(f, O0.id, id)).toMatchObject({ kind: 'ok', ticket: { career: { next: true } } });
      await Promise.all([a, b].map(id => f.store.matches.commit(f.proof, f.device, id, input(1, ok(id)))));
      expect(await careerRows(f)).toHaveLength(1);
      expect(await step(f)).toBe(1);
    });

    it('a loss, an AFK ending and a rejected log book no career gold and leave the step', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      await play(f, O0.id, lost);
      await play(f, O0.id, afk);
      await play(f, O0.id, () => ({ ok: false, reason: 'checksum', detail: null } as unknown as Outcome));
      expect(await careerRows(f)).toEqual([]);
      expect(await step(f)).toBe(0);
    });

    it('a ticket open across a deploy with a new canonical version becomes void: no step, no gold, no penalty', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      const id = await play(f, O0.id, ok, { serverVersion: 'sim-999.economy-999' });
      expect(await f.store.matches.read(f.proof, f.device, id)).toMatchObject({ status: 'void', reason: 'version' });
      expect(await f.store.ledger.entries(f.proof.accountId)).toEqual([]);
      expect(await step(f)).toBe(0);
      expect(await issue(f, O0.id)).toMatchObject({ kind: 'ok', ticket: { career: { next: true } } });
    });

    it('shadow mode: the step rises and no gold is booked; the first career match after the switch books all that waited', async () => {
      const economy = { economyLive: false }, f = await make(economy);
      await withStep(f);
      await play(f, O0.id);
      await play(f, O1.id);
      expect(await step(f)).toBe(2);
      expect(await careerRows(f)).toEqual([]);
      economy.economyLive = true;
      // A loss after the switch books nothing of its own, but pays what waited.
      await play(f, O2.id, lost);
      expect((await careerRows(f)).map(e => e.ticketId).sort()).toEqual([`career:${O0.id}`, `career:${O1.id}`].sort());
      await play(f, O2.id);
      expect((await careerRows(f)).map(e => e.gold).reduce((n, g) => n + g, 0)).toBe(O0.firstWinGold + O1.firstWinGold + O2.firstWinGold);
    });

    it('the switch without an open epoch books no career gold either', async () => {
      const f = await make({ economyLive: true }, false);
      await withStep(f);
      await play(f, O0.id);
      expect(await careerRows(f)).toEqual([]);
      expect(await step(f)).toBe(1);
    });

    it('a step kept from a local save pays nothing: a replay of an imported opponent books no career gold, the next one pays only its own', async () => {
      const f = await make({ economyLive: true });
      await withStep(f, 3);
      expect(await step(f)).toBe(3);
      await play(f, O1.id);
      expect(await careerRows(f)).toEqual([]);
      await play(f, O3.id);
      expect((await careerRows(f)).map(e => e.ticketId)).toEqual([`career:${O3.id}`]);
      expect(await step(f)).toBe(4);
    });

    it('a ticket issued while its opponent was next still pays when a kept save raised the step before it closed', async () => {
      const f = await make({ economyLive: true });
      await withStep(f);
      const id = `c${++serial}`;
      expect(await issue(f, O0.id, id)).toMatchObject({ kind: 'ok', ticket: { career: { next: true } } });
      await withStep(f, 3);
      await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id)));
      expect((await careerRows(f)).map(e => e.ticketId)).toEqual([`career:${O0.id}`]);
      expect(await step(f)).toBe(3);
    });
  });
}
