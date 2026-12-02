import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { liveAccount } from './pg-read-fence';
import { DEFAULT_REFERRAL_CONFIG, type ReferralConfig, type MatchConfig } from './config';
import { lockBalances } from './pg-quest-ledger';
import { withAccountRowsTransaction } from './pg-account-transaction';
import { newReferralCode, referralReceipt, referralRequest, type PendingResult, type ReferralStore } from './referral-store';

type Client = Pick<pg.PoolClient, 'query'>;
/** The paid sources, as `UNPAID_SOURCES` excludes them: a row of another source makes an account "not new" and names a profile. */
const PAID = "source NOT IN ('held','preopen')";
/** The invitee's distinct `match` tickets booked at or after the binding (`countedMatches` of the memory book). */
const GAMES_SQL = (account: string, boundAt: string) =>
  `(SELECT count(DISTINCT e.ticket_id) FROM ledger_entries e WHERE e.account_id=${account} AND e.source='match' AND e.ticket_id IS NOT NULL AND e.booked_at>=${boundAt})`;

/**
 * Inside the account save's linking transaction (`pgAccountSaves.select`), before the device joins and its guest docs go: binds the
 * device's unexpired code when the account is new (no device of it linked before, no paid ledger row, no referral as invitee) and
 * the code is another live account's. The device's code is cleared either way. The caller holds the account row (step 1 of the
 * lock order, FOR NO KEY UPDATE) and the device row; the insert's foreign key takes the inviter's account row FOR KEY SHARE,
 * which no request's lock blocks.
 */
export async function bindReferral(client: Client, deviceId: string, accountId: string, at: number, config: ReferralConfig = DEFAULT_REFERRAL_CONFIG): Promise<void> {
  const held = (await client.query<{ referral_code: string | null; referral_at: string | null }>('SELECT referral_code, referral_at FROM devices WHERE id=$1', [deviceId])).rows[0];
  if (!held?.referral_code) return;
  await client.query('UPDATE devices SET referral_code=NULL, referral_at=NULL WHERE id=$1', [deviceId]);
  if (at >= Number(held.referral_at) + config.ttlDays * 86_400_000) return;
  const owner = (await client.query<{ account_id: string | null }>('SELECT account_id FROM referral_codes WHERE code=$1', [held.referral_code])).rows[0]?.account_id ?? null;
  if (owner === null || owner === accountId) return;
  const used = await client.query(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM devices WHERE account_id=$1) OR EXISTS (SELECT 1 FROM referrals WHERE invitee_account_id=$1)
       OR EXISTS (SELECT 1 FROM ledger_entries WHERE account_id=$1 AND ${PAID})`, [accountId]);
  if (used.rowCount) return;
  await client.query('INSERT INTO referrals(inviter_account_id, invitee_account_id, bound_at) VALUES($1,$2,$3) ON CONFLICT (invitee_account_id) DO NOTHING', [owner, accountId, at]);
}

/** The account's rows on the purge (inside `pgDeletions`, idempotent for the journal's replay): rows as inviter go, rows as invitee stay without the account, the code is retired. */
export async function deleteAccountReferrals(client: Client, accountId: string): Promise<void> {
  await client.query('DELETE FROM referrals WHERE inviter_account_id=$1', [accountId]);
  await client.query('UPDATE referrals SET invitee_account_id=NULL WHERE invitee_account_id=$1', [accountId]);
  await client.query('UPDATE referral_codes SET account_id=NULL WHERE account_id=$1', [accountId]);
}

/**
 * The profile that receives the inviter's gold (`inviterProfileOf`): the most recent paid ledger row's profile, else the
 * first live profile of the saved collection, else the board-entry profile; null with none of these.
 */
async function inviterProfileIn(client: Client, accountId: string): Promise<string | null> {
  const r = await client.query<{ profile_id: string | null }>(
    `SELECT COALESCE(
       (SELECT profile_id FROM ledger_entries WHERE account_id=$1 AND ${PAID} ORDER BY id DESC LIMIT 1),
       (SELECT substr(d->>'key', 9) FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) WITH ORDINALITY AS x(d, n)
         WHERE c.account_id=$1 AND d->>'key' LIKE 'profile:%' AND jsonb_typeof(d->'body') <> 'null' ORDER BY n LIMIT 1),
       (SELECT profile_id FROM board_entries WHERE account_id=$1)) AS profile_id`, [accountId]);
  return r.rows[0]?.profile_id ?? null;
}

/**
 * The referral book on PostgreSQL (migration 043). `payoutIfDue` is its own transaction, run after the invitee's settlement has
 * committed (`pgMatchStore`'s after-commit step), never inside it: the inviter holds no seat of the ticket, so its rows would break
 * the settlement's lock order. Its own order follows the settlement's: both accounts' rows FOR KEY SHARE in id order (step 2),
 * the referral row, then the two balance rows in (account, profile) order (step 6). A deletion takes the account row FOR UPDATE
 * first, so it and a payout never wait on each other in a cycle.
 */
export function pgReferralStore(pool: pg.Pool, config: ReferralConfig = DEFAULT_REFERRAL_CONFIG, economy: Partial<Pick<MatchConfig, 'economyLive'>> = { economyLive: false }): ReferralStore {
  const ttlMs = config.ttlDays * 86_400_000;
  return {
    async code(accountId) {
      for (;;) {
        const known = (await pool.query<{ code: string }>('SELECT code FROM referral_codes WHERE account_id=$1', [accountId])).rows[0];
        if (known) return known.code;
        // A taken code (any account's, a retired one included) or a concurrent mint of this account inserts nothing: read again.
        const made = await pool.query<{ code: string }>('INSERT INTO referral_codes(code, account_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING code', [newReferralCode(), accountId]);
        if (made.rows[0]) return made.rows[0].code;
      }
    },
    async ownerOf(code) {
      return (await pool.query<{ account_id: string | null }>('SELECT account_id FROM referral_codes WHERE code=$1', [code])).rows[0]?.account_id ?? null;
    },
    async invitation(code, deviceId, at) {
      // One read: the code's owner and board name (the leaderboard's rule: none when hidden or the deletion is pending), and the asking device's link and pending code (no row for an unknown device).
      // A retired code keeps its row without an account: it reads as unknown.
      const row = (await pool.query<{ name: string | null; linked: boolean | null; referral_at: string | null }>(
        `SELECT b.name, d.account_id IS NOT NULL AS linked, d.referral_at
           FROM referral_codes c
           LEFT JOIN board_entries b ON b.account_id = c.account_id AND NOT b.hidden AND ${liveAccount('c.account_id')}
           LEFT JOIN devices d ON d.id = $2
          WHERE c.code=$1 AND c.account_id IS NOT NULL`, [code, deviceId])).rows[0];
      if (!row) return null;
      if (row.linked === true) return 'not-a-guest';
      if (row.referral_at !== null && at < Number(row.referral_at) + ttlMs) return 'kept';
      return { name: row.name, gold: config.gold };
    },
    setPending(deviceId, code, at) {
      return withAccountRowsTransaction(pool, async (client): Promise<PendingResult> => {
        const d = (await client.query<{ account_id: string | null; referral_at: string | null }>('SELECT account_id, referral_at FROM devices WHERE id=$1 FOR UPDATE', [deviceId])).rows[0];
        if (!d) return 'unknown-device';
        if (d.account_id !== null) return 'not-a-guest';
        if (!(await client.query('SELECT 1 FROM referral_codes WHERE code=$1 AND account_id IS NOT NULL', [code])).rowCount) return 'unknown-code';
        if (d.referral_at !== null && at < Number(d.referral_at) + ttlMs) return 'kept';
        await client.query('UPDATE devices SET referral_code=$2, referral_at=$3 WHERE id=$1', [deviceId, code, at]);
        return 'stored';
      });
    },
    async payoutIfDue(invitee, at) {
      if (!economy.economyLive) return false;
      const seen = (await pool.query<{ inviter_account_id: string }>('SELECT inviter_account_id FROM referrals WHERE invitee_account_id=$1 AND paid_at IS NULL', [invitee])).rows[0];
      if (!seen) return false;
      return withAccountRowsTransaction(pool, async client => {
        if (!(await client.query('SELECT 1 FROM economy_epochs WHERE closed_at IS NULL')).rowCount) return false;
        const accounts = [seen.inviter_account_id, invitee].sort();
        await client.query('SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [accounts]);
        if ((await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id = ANY($1::uuid[])', [accounts])).rowCount) return false;
        const r = (await client.query<{ id: string; inviter_account_id: string; bound_at: string }>(
          'SELECT id, inviter_account_id, bound_at FROM referrals WHERE invitee_account_id=$1 AND paid_at IS NULL FOR UPDATE', [invitee])).rows[0];
        if (!r || r.inviter_account_id !== seen.inviter_account_id) return false;
        const counted = await client.query<{ games: string; profile_id: string | null }>(
          `SELECT ${GAMES_SQL('$1', '$2')} AS games,
             (SELECT profile_id FROM ledger_entries WHERE account_id=$1 AND source='match' AND ticket_id IS NOT NULL AND booked_at>=$2 ORDER BY id DESC LIMIT 1) AS profile_id`,
          [invitee, r.bound_at]);
        const { games, profile_id: inviteeProfile } = counted.rows[0]!;
        if (Number(games) < config.games || inviteeProfile === null) return false;
        const inviterProfile = await inviterProfileIn(client, r.inviter_account_id);
        if (inviterProfile === null) return false;
        const sides = [[r.inviter_account_id, inviterProfile], [invitee, inviteeProfile]] as const;
        await lockBalances(client, sides, at);
        for (const [accountId, profileId] of sides) {
          // The request index (025) and the receipt's unique key make a repeat insert nothing; only a new row moves the balance.
          const booked = await client.query(
            "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,NULL,'referral',$5,0,$6,$7) ON CONFLICT DO NOTHING",
            [accountId, profileId, referralReceipt(r.id), referralRequest(r.id), config.gold, ECONOMY_VERSION, at]);
          if (booked.rowCount) await client.query('UPDATE ledger_balances SET gold=gold+$3, gold_earned=gold_earned+$3, updated_at=$4 WHERE account_id=$1 AND profile_id=$2', [accountId, profileId, config.gold, at]);
        }
        await client.query('UPDATE referrals SET paid_at=$2 WHERE id=$1', [r.id, at]);
        return true;
      });
    },
    async list(inviter) {
      const rows = (await pool.query<{ invitee_account_id: string | null; bound_at: string; paid_at: string | null; seen_at: string | null; name: string | null; games: string }>(
        `SELECT r.invitee_account_id, r.bound_at, r.paid_at, r.seen_at, b.name, ${GAMES_SQL('r.invitee_account_id', 'r.bound_at')} AS games
           FROM referrals r LEFT JOIN board_entries b ON b.account_id = r.invitee_account_id WHERE r.inviter_account_id=$1 ORDER BY r.id`, [inviter])).rows;
      return rows.map(r => ({
        name: r.invitee_account_id === null ? null : r.name, invitedAt: Number(r.bound_at),
        games: r.paid_at !== null ? config.games : r.invitee_account_id === null ? 0 : Math.min(config.games, Number(r.games)),
        needed: config.games, paid: r.paid_at !== null, seen: r.seen_at !== null,
      }));
    },
    async markSeen(inviter, at) {
      await pool.query('UPDATE referrals SET seen_at=$2 WHERE inviter_account_id=$1 AND paid_at IS NOT NULL AND seen_at IS NULL', [inviter, at]);
    },
  };
}
