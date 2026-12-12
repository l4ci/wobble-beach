import type pg from 'pg';
import type { AccountCollection, VerifiedResult } from '@wobble/shared';
import { ECONOMY_VERSION, type QuestState } from '@wobble/shared/match';
import { defaultLedgerError, lockedBalanceIn, pairKey, priorEntryIn, writeBalance } from './pg-ledger';
import { isLockConflict } from './store-faults';
import type { HeldSeats } from './ending-counts';
import { applyEntries, priorUnder, seatHeld, type LedgerEntry } from './ledger';
import type { StoredTicket } from './match-store';
import {
  closeAtOpening, decideQuestClaim, questClaimEntry, questClaimOf, questCreditOf, questDocsOf, questReceipt, questVisitOf, type QuestDocs, type QuestStore,
} from './quest-ledger';
import { withAccountTransaction } from './pg-account-transaction';
import { holdsProfile } from './account-save-view';

type Client = Pick<pg.PoolClient, 'query'>;
/** The `profile:<id>` and `stats:<id>` documents of the account's stored collection, read in the caller's transaction. */
export async function storedDocs(client: Client, accountId: string, profileId: string): Promise<AccountCollection> {
  const r = await client.query<{ d: AccountCollection[number] }>(
    `SELECT d FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d
      WHERE c.account_id=$1 AND d->>'key' = ANY($2::text[])`, [accountId, [`profile:${profileId}`, `stats:${profileId}`]]);
  return r.rows.map(row => row.d);
}
/** The zone and inventory of `profileId` from the account's stored documents. */
export async function questDocs(client: Client, accountId: string, profileId: string): Promise<QuestDocs> {
  return questDocsOf(await storedDocs(client, accountId, profileId), profileId);
}

/**
 * Creates (if missing) and locks the balance rows of `pairs` in (account, profile) order: step 6 of the settlement lock order, and
 * the lock every quest write of a profile takes before its `quest_state` row (step 8), so two writers of one profile's quests
 * wait on the balance row and the state row is never inserted twice. The pairs whose row this call created.
 */
export async function lockBalances(client: Client, pairs: readonly (readonly [string, string])[], at: number): Promise<Set<string>> {
  const fresh = new Set<string>();
  for (const [a, p] of [...pairs].sort(([a1, p1], [a2, p2]) => a1.localeCompare(a2) || p1.localeCompare(p2))) {
    const made = await client.query(
      'INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,$3) ON CONFLICT DO NOTHING', [a, p, at]);
    if (made.rowCount) fresh.add(pairKey(a, p));
    await client.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [a, p]);
  }
  return fresh;
}

/**
 * The one posting step of a reward or purchase on PostgreSQL (#1821, #2094): inserts `rows` in order, then per (account, profile)
 * that got a row reads its balance row and writes the full row `applyEntries` leaves (`writeBalance`, `updated_at` = `at`): a paid
 * row's gold counts, a spend leaves `gold_earned`, an unpaid row (`held`, `preopen`) moves nothing. The caller holds the balance rows
 * (`lockBalances`, or the shop's step 6 lock), so the read takes no new lock. `repeat`: `skip` lets a row whose receipt or request
 * id the unique keys already hold insert nothing and move nothing (ON CONFLICT DO NOTHING, which is why `applyEntries` sees no
 * booked rows here); `throw` lets the unique violation fail the transaction, the last fence of a source whose own reads under its
 * locks already exclude a repeat. The number of rows inserted.
 */
export async function pgPostEntries(client: Client, rows: readonly LedgerEntry[], at: number, repeat: 'skip' | 'throw'): Promise<number> {
  const inserted = new Map<string, LedgerEntry[]>();
  let n = 0;
  for (const e of rows) {
    const booked = await client.query(
      `INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)${repeat === 'skip' ? ' ON CONFLICT DO NOTHING' : ''}`,
      [e.accountId, e.profileId, e.ticketId, e.requestId ?? null, e.itemId ?? null, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
    if (!booked.rowCount) continue;
    n++;
    const k = pairKey(e.accountId, e.profileId);
    inserted.set(k, [...(inserted.get(k) ?? []), e]);
  }
  for (const list of inserted.values()) {
    const { accountId, profileId } = list[0]!, before = await lockedBalanceIn(client, accountId, profileId);
    // No balance row (a purchase of a profile that never booked): nothing to write, as the former UPDATE matched no row.
    if (before) await writeBalance(client, accountId, profileId, applyEntries(before, [], list).balance, at);
  }
  return n;
}

/** The profile's server quest state; the caller holds its balance row lock. */
export async function readQuestState(client: Client, accountId: string, profileId: string, lock: boolean): Promise<QuestState | null> {
  const r = await client.query<{ state: QuestState }>(`SELECT state FROM quest_state WHERE account_id=$1 AND profile_id=$2${lock ? ' FOR UPDATE' : ''}`, [accountId, profileId]);
  return r.rows[0]?.state ?? null;
}

/** Stores the profile's quest state; the caller holds its balance row lock (step 6). A settlement or a visit pays nothing (#1408). */
export async function writeQuestState(client: Client, accountId: string, profileId: string, state: QuestState, at: number): Promise<void> {
  await client.query(
    'INSERT INTO quest_state(account_id,profile_id,state,updated_at) VALUES($1,$2,$3::jsonb,$4) ON CONFLICT (account_id,profile_id) DO UPDATE SET state=EXCLUDED.state, updated_at=EXCLUDED.updated_at',
    [accountId, profileId, JSON.stringify(state), at]);
}

/** Drops balance rows this write created only to lock them: nothing was paid into them, as `bookSettled` does. */
export async function dropUnpaid(client: Client, fresh: Set<string>, pairs: readonly (readonly [string, string])[]): Promise<void> {
  for (const [a, p] of pairs) if (fresh.has(pairKey(a, p))) await client.query('DELETE FROM ledger_balances WHERE account_id=$1 AND profile_id=$2', [a, p]);
}

/**
 * Credits the quests of the seats of a ticket this transaction settles with `result` (#1345), after its ledger booking and under
 * the same locks: (1)-(5) as `lockTicket` (accounts, ticket, ending counts, ratings), (6) the seats' balance rows in (account, profile)
 * order, (8) their `quest_state` rows in the same order. Under its own savepoint: a fault is reported and rolled back, the ticket and its match booking still commit
 * (shadow). A lock conflict or a statement timeout fails the whole transaction, as in `bookSettled`
 * (`isLockConflict`), so the ticket stays open and its retry credits once. A seat whose match gold `held` holds (`seatHeld`, #1479)
 * is not credited and its rows are not locked.
 */
export async function creditQuests(client: Client, t: StoredTicket, result: VerifiedResult, at: number, held: HeldSeats | null = null, onError: (e: unknown) => void = defaultLedgerError): Promise<void> {
  const seats = ([[t.accountId, t.profileId, 0], [t.opponentAccountId, t.opponentProfileId, 1]] as const)
    .filter((s): s is readonly [string, string, 0 | 1] => s[0] !== null && s[1] !== null && !seatHeld(held, s[2]))
    .sort(([a1, p1], [a2, p2]) => a1.localeCompare(a2) || p1.localeCompare(p2));
  if (!seats.length) return;
  const pairs = seats.map(([a, p]) => [a, p] as const);
  await client.query('SAVEPOINT quest_credit');
  try {
    const fresh = await lockBalances(client, pairs, at), done = new Set<string>();
    for (const [a, p, side] of seats) {
      if (done.has(pairKey(a, p))) continue;
      done.add(pairKey(a, p));
      const credit = questCreditOf(await readQuestState(client, a, p, true), t, side, result, await questDocs(client, a, p), at);
      if (credit) await writeQuestState(client, a, p, credit.state, at);
    }
    await dropUnpaid(client, fresh, pairs);
    await client.query('RELEASE SAVEPOINT quest_credit');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT quest_credit');
    await client.query('RELEASE SAVEPOINT quest_credit');
    if (isLockConflict(e)) throw e;
    onError(e);
  }
}

/**
 * The opening's close (`closeAtOpening`, #1531) of the profile's quest state, in the opening's transaction. That transaction
 * holds `ledger_balances` IN EXCLUSIVE MODE, which every quest writer takes before its `quest_state` row (lock order step 6
 * before 8), so no claim or settlement of the profile runs in between. Writes only when it closes a quest, and then creates the
 * row when the profile has none yet (#1539); the count.
 */
export async function closeQuestsAtOpening(client: Client, accountId: string, profileId: string, claimed: readonly string[], at: number): Promise<number> {
  if (!claimed.length) return 0;
  const previous = await readQuestState(client, accountId, profileId, true);
  const { state, closed } = closeAtOpening(previous, profileId, await questDocs(client, accountId, profileId), claimed, at);
  if (closed) await writeQuestState(client, accountId, profileId, state!, at);
  return closed;
}

/** The account's quest states; called inside the account-deletion purge (the rows also cascade with the account row). */
export async function deleteAccountQuests(client: Client, accountId: string): Promise<void> {
  await client.query('DELETE FROM quest_state WHERE account_id=$1', [accountId]);
}

export function pgQuestStore(pool: pg.Pool): QuestStore {
  return {
    state: (accountId, profileId) => readQuestState(pool, accountId, profileId, false),
    /**
     * Lock order as a settlement's tail: (1) the requester's account row (`withAccountTransaction`), (6) the profile's balance row,
     * (8) its quest state row. No ticket is held, and a settlement takes its balance rows before its quest rows too, so a visit
     * and a settlement of one profile wait on the balance row, never on each other in a cycle.
     */
    visit(proof, device, profileId, at) {
      return withAccountTransaction(pool, proof, device, async client => {
        const docs = await storedDocs(client, proof.accountId, profileId);
        if (!holdsProfile(docs, profileId)) return 'unknown-profile' as const;
        const pair = [[proof.accountId, profileId]] as const, fresh = await lockBalances(client, pair, at);
        const credit = questVisitOf(await readQuestState(client, proof.accountId, profileId, true), profileId, questDocsOf(docs, profileId), at);
        if (credit) await writeQuestState(client, proof.accountId, profileId, credit.state, at);
        await dropUnpaid(client, fresh, pair);
        return 'ok' as const;
      });
    },
    /**
     * A quest claim (#1408 AC-5), one transaction per request, in the visit's lock order: (1) the requester's account row
     * (`withAccountTransaction`, `FOR NO KEY UPDATE`; it serialises every claim of the account, so the request-id and receipt reads
     * cannot race), (6) the profile's balance row, (8) its quest state row. A settlement takes (6) before (8) too, so a claim and
     * a settlement of one profile wait on the balance row and the settlement cannot write back a state without the receipt. The
     * ledger's unique key on the receipt and the request index of migration 025 are the last fences.
     */
    claim(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId, receipt = questReceipt(input.questId);
        // Any source: a request id is unique per account across commands (025's index), so a purchase's or a claim's id is taken.
        const prior = priorUnder(await priorEntryIn(client, me, input.requestId), 'quest', questClaimOf);
        if (prior) return decideQuestClaim(input, { prior, holdsProfile: true, state: null, booked: false }).result;
        if (!holdsProfile(await storedDocs(client, me, input.profileId), input.profileId)) return { kind: 'unknown-profile' as const };
        const pair = [[me, input.profileId]] as const, fresh = await lockBalances(client, pair, input.at);
        const state = await readQuestState(client, me, input.profileId, true);
        const booked = (await client.query("SELECT 1 FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND ticket_id=$3 AND source='quest'", [me, input.profileId, receipt])).rowCount !== 0;
        const decided = decideQuestClaim(input, { prior: null, holdsProfile: true, state, booked });
        if (decided.result.kind !== 'ok' || !decided.state) { await dropUnpaid(client, fresh, pair); return decided.result; }
        const e = questClaimEntry(me, decided.result.claim, ECONOMY_VERSION);
        await pgPostEntries(client, [e], input.at, 'throw');
        await writeQuestState(client, me, input.profileId, decided.state, input.at);
        return decided.result;
      });
    },
  };
}
