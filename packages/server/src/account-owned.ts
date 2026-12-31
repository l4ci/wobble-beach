import type pg from 'pg';
import { deleteAccountReplays } from './pg-replay-store';
import { deleteAccountMatches } from './pg-match-store';
import { deleteAccountLedger } from './pg-ledger';
import { deleteAccountQuests } from './pg-quest-ledger';
import { deleteAccountProgress } from './pg-achievement-progress';
import { deleteAccountReferrals } from './pg-referral-store';

/** A PostgreSQL purge step, run inside the deletion's purge transaction. */
export type PgAccountPurge = (client: pg.PoolClient, accountId: string) => Promise<void>;

/** The account-owned stores an account deletion purges (#2003), in purge order. The memory store calls each `store`'s
 *  `deleteAllForAccount`; PostgreSQL runs `pg` in the purge transaction, or leaves `cascade` rows to the foreign key to
 *  accounts. Account, device and grant rows stay with each store's own purge. The catalog guard
 *  (test/deletion-coverage.int.test.ts, #1512) is red on any PostgreSQL account table neither path empties. */
export const ACCOUNT_OWNED = [
  { store: 'replays', pg: deleteAccountReplays },
  { store: 'boardEntries', pg: 'cascade' },
  { store: 'matches', pg: deleteAccountMatches },
  { store: 'ledger', pg: deleteAccountLedger },
  { store: 'ratings', pg: 'cascade' },
  { store: 'endings', pg: 'cascade' },
  { store: 'quests', pg: deleteAccountQuests },
  { store: 'progress', pg: deleteAccountProgress },
  { store: 'tournaments', pg: 'cascade' },
  { store: 'referrals', pg: deleteAccountReferrals },
  { store: 'friends', pg: 'cascade' },
  { store: 'feedback', pg: 'cascade' },
  { store: 'push', pg: 'cascade' },
] as const satisfies readonly { store: string; pg: PgAccountPurge | 'cascade' }[];

export type AccountOwnedStore = (typeof ACCOUNT_OWNED)[number]['store'];
