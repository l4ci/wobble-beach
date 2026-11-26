import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { withAccountTransaction } from './pg-account-transaction';
import type { LedgerSource } from './ledger';
import { holdsProfile } from './pg-match-store';
import { decide, decideSet, purchaseEntry, setPurchaseEntries, setPurchaseOf, type ShopStore } from './shop';

interface BalanceRow { gold: string }
interface BookedRow { source: LedgerSource; request_id: string; profile_id: string; item_id: string | null; gold: string; booked_at: string }
interface PriorRow { source: string; profile_id: string; item_id: string; gold: string; booked_at: string }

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
        const prior = (await client.query<PriorRow>('SELECT source, profile_id, item_id, gold, booked_at FROM ledger_entries WHERE account_id=$1 AND request_id=$2', [me, input.requestId])).rows[0];
        // A set of two or more parts also wrote `setPartKey` rows under the id: the id booked a set, not this item.
        const setRows = prior ? (await client.query("SELECT 1 FROM ledger_entries WHERE account_id=$1 AND starts_with(request_id, $2 || '/') LIMIT 1", [me, input.requestId])).rowCount !== 0 : false;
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
          prior: !prior ? null : prior.source !== 'purchase' || setRows ? 'taken' : { requestId: input.requestId, profileId: prior.profile_id, itemId: prior.item_id, price: -Number(prior.gold), bookedAt: Number(prior.booked_at) },
          holdsProfile: holds, owned,
          balance: balance ? { gold: Number(balance.gold), xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } : null,
        });
        if (result.kind !== 'ok' || prior) return result;
        const e = purchaseEntry(me, result.purchase, ECONOMY_VERSION);
        await client.query(
          'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9)',
          [e.accountId, e.profileId, e.requestId, e.itemId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
        await client.query('UPDATE ledger_balances SET gold=gold-$3, updated_at=$4 WHERE account_id=$1 AND profile_id=$2', [me, input.profileId, result.purchase.price, input.at]);
        return result;
      });
    },
    // A set (#1511): the same locks in the same order, every part's entry and the balance in this one transaction.
    purchaseSet(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId;
        // The entry under the request id first (any source), then the set's further parts (`setPartKey`) in booking order.
        const booked = (await client.query<BookedRow>(
          "SELECT source, request_id, profile_id, item_id, gold, booked_at FROM ledger_entries WHERE account_id=$1 AND (request_id=$2 OR starts_with(request_id, $2 || '/')) ORDER BY request_id=$2 DESC, id",
          [me, input.requestId])).rows;
        const prior = booked[0]?.request_id === input.requestId
          ? setPurchaseOf(booked.map(r => ({ source: r.source, requestId: r.request_id, profileId: r.profile_id, ...(r.item_id === null ? {} : { itemId: r.item_id }), gold: Number(r.gold), bookedAt: Number(r.booked_at) })))
          : null;
        const holds = prior ? true : await holdsProfile(client, me, input.profileId);
        const balance = (await client.query<BalanceRow>('SELECT gold FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, input.profileId])).rows[0];
        // Bought on the server, or held by the profile's opening in the open epoch (#1530), read under the balance lock as in `purchase`.
        const owned = (await client.query<{ item_id: string }>(
          `SELECT item_id FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND source='purchase'
           UNION ALL SELECT jsonb_array_elements_text(o.owned) FROM economy_openings o JOIN economy_epochs ep ON ep.epoch=o.epoch AND ep.closed_at IS NULL
             WHERE o.account_id=$1 AND o.profile_id=$2`, [me, input.profileId])).rows.map(r => r.item_id);
        const result = decideSet(input, { prior, holdsProfile: holds, owned, balance: balance ? { gold: Number(balance.gold), xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } : null });
        if (result.kind !== 'ok' || prior) return result;
        for (const e of setPurchaseEntries(me, result.purchase, ECONOMY_VERSION)) {
          await client.query(
            'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9)',
            [e.accountId, e.profileId, e.requestId, e.itemId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
        }
        await client.query('UPDATE ledger_balances SET gold=gold-$3, updated_at=$4 WHERE account_id=$1 AND profile_id=$2', [me, input.profileId, result.purchase.price, input.at]);
        return result;
      });
    },
  };
}
