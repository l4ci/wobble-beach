/**
 * The read-side deletion fence on PostgreSQL (#1665): an account inside a pending deletion, or a revoked device, does not count.
 * Every stats, leaderboard, admin and sweep read that leaves them out uses these two fragments; no query restates them
 * (`test/read-fence.test.ts` checks the sources). The write side is `assertAccountNotFenced` in `pg-account-transaction.ts`.
 *
 * Each fragment is a SQL condition on a column of the outer query, passed as trusted SQL text (a column name or a parameter
 * such as `$1`, never a value). The subquery alias is `fence_`, so it cannot shadow an alias of the outer query.
 */

/** True when the account `accountId` names is not pending deletion; true for a NULL account (a guest device, an empty seat). */
export const liveAccount = (accountId: string): string =>
  `NOT EXISTS (SELECT 1 FROM pending_account_deletions fence_ WHERE fence_.account_id = ${accountId})`;

/** True when the device secret hash `secretHash` names is not revoked. */
export const liveDevice = (secretHash: string): string =>
  `NOT EXISTS (SELECT 1 FROM revoked_device_tokens fence_ WHERE fence_.token_hash = ${secretHash})`;
