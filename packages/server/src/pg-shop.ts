import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { withAccountTransaction } from './pg-account-transaction';
import { priorUnder } from './ledger';
import { entryOf, priorEntryIn, type EntryRow } from './pg-ledger';
import { holdsProfile } from './pg-match-store';
import { pgPostEntries } from './pg-quest-ledger';
import { decide, decideSet, purchaseEntry, purchaseOf, setPurchaseEntries, setPurchaseOf, type ShopStore } from './shop';

interface BalanceRow { gold: string }

/**
 * Purchases on PostgreSQL (#1344), one transaction per request. Lock order (docs/accounts.md, the ledger's single order for
 * every path that books): (1) the own account row, `FOR NO KEY UPDATE` (`withAccountTransaction`; it serialises every
 * purchase of the account, so the request-id and ownership reads cannot race), (2) no seats, (3) no ticket, (4) no ending counts, (5) no
 * ratings, (6) the profile's balance row `FOR UPDATE`, which a concurrent ticket booking of the same profile also takes. The unique indexes of
 * migration 025 on (account, request id) and on a profile's purchased item are the last fence.
 */
export function pgShopStore(pool: pg.Pool): ShopStore {
  return {
    purchase(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId;
        // Any source: an achievement claim (#1409) shares the account's request index.
        const anchor = await priorEntryIn(client, me, input.requestId);
        // A set of two or more parts also wrote `setPartKey` rows under the id: the id booked a set, not this item.
        const setRows = anchor ? (await client.query("SELECT 1 FROM ledger_entries WHERE account_id=$1 AND starts_with(request_id, $2 || '/') LIMIT 1", [me, input.requestId])).rowCount !== 0 : false;
        const prior = priorUnder(anchor, 'purchase', e => (setRows ? null : purchaseOf(e)));
        const holds = prior ? true : await holdsProfile(client, me, input.profileId);
        // Locked before ownership is read: a booking of the same profile settles first or after, never between.
        const balance = (await client.query<BalanceRow>('SELECT gold FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, input.profileId])).rows[0];
        // Bought on the server, or held by the profile's opening in the open epoch (#1530). The opening writes under an exclusive
        // lock on ledger_balances, so the balance lock above orders this read after it.
        const owned = (await client.query(
          `SELECT 1 FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND item_id=$3 AND source='purchase'
           UNION ALL SELECT 1 FROM economy_openings o JOIN economy_epochs ep ON ep.epoch=o.epoch AND ep.closed_at IS NULL
             WHERE o.account_id=$1 AND o.profile_id=$2 AND o.owned @> jsonb_build_array($3::text)`,
          [me, input.profileId, input.itemId])).rowCount !== 0;
        const result = decide(input, {
          prior, holdsProfile: holds, owned,
          balance: balance ? { gold: Number(balance.gold), xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } : null,
        });
        if (result.kind !== 'ok' || prior) return result;
        // Under the balance lock above: the posting step reads that row and writes it back (#2094).
        await pgPostEntries(client, [purchaseEntry(me, result.purchase, ECONOMY_VERSION)], input.at, 'throw');
        return result;
      });
    },
    // A set (#1511): the same locks in the same order, every part's entry and the balance in this one transaction.
    purchaseSet(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId;
        // The entry under the request id first (any source), then the set's further parts (`setPartKey`) in booking order.
        const rows = (await client.query<EntryRow>(
          "SELECT * FROM ledger_entries WHERE account_id=$1 AND (request_id=$2 OR starts_with(request_id, $2 || '/')) ORDER BY request_id=$2 DESC, id",
          [me, input.requestId])).rows.map(entryOf);
        const anchor = rows[0]?.requestId === input.requestId ? rows[0] : null;
        const prior = priorUnder(anchor, 'purchase', () => setPurchaseOf(rows));
        const holds = prior ? true : await holdsProfile(client, me, input.profileId);
        const balance = (await client.query<BalanceRow>('SELECT gold FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, input.profileId])).rows[0];
        // Bought on the server, or held by the profile's opening in the open epoch (#1530), read under the balance lock as in `purchase`.
        const owned = (await client.query<{ item_id: string }>(
          `SELECT item_id FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND source='purchase'
           UNION ALL SELECT jsonb_array_elements_text(o.owned) FROM economy_openings o JOIN economy_epochs ep ON ep.epoch=o.epoch AND ep.closed_at IS NULL
             WHERE o.account_id=$1 AND o.profile_id=$2`, [me, input.profileId])).rows.map(r => r.item_id);
        const result = decideSet(input, { prior, holdsProfile: holds, owned, balance: balance ? { gold: Number(balance.gold), xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } : null });
        if (result.kind !== 'ok' || prior) return result;
        await pgPostEntries(client, setPurchaseEntries(me, result.purchase, ECONOMY_VERSION), input.at, 'throw');
        return result;
      });
    },
  };
}
