import { expect, it } from 'vitest';
import type { AuthStore } from '../src/auth-store';
import type { DocStore } from '../src/store';
import { utcDay } from '../src/admin-store';
import { leaderboardReader } from '../src/leaderboard';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { DeletionPendingError, type DeletionJournal } from '../src/deletion-store';
import { activate, DAY, NOW } from './admin-store-contract';
import { contractSuite } from './contract-guard';
import { input, ok, ticket } from './ledger-contract';
import { MATCH_TICKET_TTL_MS } from '@wobble/shared';

/**
 * The read-side deletion fence (#1665) on memory (read-fence.test.ts) and PostgreSQL (read-fence.int.test.ts): an account
 * whose deletion is pending is absent from every admin read and from the leaderboard, through the real deletion path
 * halted after its fence.
 */
export interface FenceRig {
  store: DocStore; auth: AuthStore;
  /** The time the next device is created at (memory: the store clock). */
  setTime(at: number): void;
  /** Moves a created device to `at` (PostgreSQL: its `created_at`). */
  stamp?(device: string, at: number): Promise<void>;
  /** Writes an account's rating, the way a settled ranked game leaves it. */
  seed(accountId: string, rating: number, games: number): Promise<void>;
}
interface Seat { proof: AccountProof; device: string }

const CREATED = NOW - DAY;
const journal = (): DeletionJournal => ({ read: async () => [], append: async () => {} });

export function readFenceContract(name: string, make: () => Promise<FenceRig>): void {
  contractSuite(`1665 ${name} read-side deletion fence`, () => {
    /** An activated account with a linked device, an account save, a rating and a published board entry. */
    async function seat(f: FenceRig, tag: string): Promise<Seat> {
      const a = await activate(f.auth, tag, CREATED);
      const proof: AccountProof = { accountId: a.accountId, sessionHash: `session-${tag}`, now: () => NOW };
      f.setTime(CREATED); const device = await f.store.createDevice(`device-${tag}`); await f.stamp?.(device, CREATED);
      const doc = { key: 'streak:1' as const, body: { cur: 1, best: 1 }, updatedAt: 1 };
      await f.store.accounts.select(proof, device, { local: [doc], accountRevision: 0, deviceRevision: 0, choice: 'local' }, limits);
      await f.seed(a.accountId, 1000, 3);
      await f.store.boardEntries.publish(proof, device, { profileId: `prof-${tag}`, name: tag, country: 'DE', chosen: false });
      // A verified bot match (#2159).
      const bot = `bot-${tag}`;
      expect(await f.store.matches.issue(proof, device, { ...ticket(bot, 'bot', null), issuedAt: CREATED, expiresAt: CREATED + MATCH_TICKET_TTL_MS }, 20)).toMatchObject({ kind: 'ok' });
      expect(await f.store.matches.commit(proof, device, bot, input(1, ok(bot), { now: CREATED + 1 }))).toMatchObject({ kind: 'verdict' });
      return { proof, device };
    }
    /** Every fenced read, as the ids, counts and names the live accounts leave in it. */
    async function reads(f: FenceRig, reader: Seat) {
      const [stats, perDay, page, admin, devicesPerDay, bots, board] = await Promise.all([
        f.auth.stats(NOW), f.auth.accountsPerDay(NOW), f.auth.accountsPage(null), f.store.admin.stats(NOW), f.store.admin.devicesPerDay(NOW), f.store.admin.botMatchesPerDay(NOW),
        leaderboardReader(f.store.leaderboard, 0).read(reader.proof, reader.device),
      ]);
      return {
        accounts: stats.total, accounts7Days: stats.new7Days, accountsPerDay: perDay,
        page: page.accounts.map(a => [a.accountId, a.deviceCount]).sort(),
        devices7Days: admin.devices.new7Days, accountDocuments: admin.storage.accountDocuments, devicesPerDay,
        botMatches: bots.reduce((n, b) => n + b.matches, 0),
        board: board.top.map(r => r.name).sort(),
      };
    }

    it('a pending deletion leaves the account out of admin stats, per-day series, the account page and the leaderboard', async () => {
      const f = await make();
      f.store.accounts.bindSessionCheck?.(f.auth.isSessionLive!.bind(f.auth));
      if (f.auth.memoryDeletion) f.store.deletions.bindAuth?.(f.auth.memoryDeletion);
      const gone = await seat(f, 'gone'), stays = await seat(f, 'stays');
      const day = utcDay(CREATED);
      expect(await reads(f, stays)).toEqual({
        accounts: 2, accounts7Days: 2, accountsPerDay: [{ day, accounts: 2 }],
        page: [[gone.proof.accountId, 1], [stays.proof.accountId, 1]].sort(),
        devices7Days: 2, accountDocuments: 2, devicesPerDay: [{ day, devices: 2, guestDevices: 0 }], botMatches: 2, board: ['gone', 'stays'],
      });
      expect(await f.auth.issueDeletion('delete-gone', gone.proof, NOW + DAY)).not.toBeNull();
      const halted = f.store.deletions.delete(gone.proof, 'delete-gone', journal(), { beforePurge: async () => { throw new Error('halt after fence'); } });
      await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
      expect(await reads(f, stays)).toEqual({
        accounts: 1, accounts7Days: 1, accountsPerDay: [{ day, accounts: 1 }], page: [[stays.proof.accountId, 1]],
        devices7Days: 1, accountDocuments: 1, devicesPerDay: [{ day, devices: 1, guestDevices: 0 }], botMatches: 1, board: ['stays'],
      });
    });
  });
}
