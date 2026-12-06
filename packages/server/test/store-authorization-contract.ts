import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { accountHarness, collection } from './account-saves-contract';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { DeletionPendingError, type DeletionJournal } from '../src/deletion-store';
import type { DeletionIntent } from '../src/deletion-journal';
import { CloudUnavailableError } from '../src/store';

type Harness = Awaited<ReturnType<typeof accountHarness>>;

/**
 * The authorization rule of every account-bound store call, in the order the checks run (#1509).
 * The first failing check decides the answer:
 *   1. account deleted                         -> unauthorized
 *   2. account pending deletion (the fence)    -> CloudUnavailableError
 *   3. session not live, device missing or revoked -> unauthorized
 *   4. device linked to another account        -> account-linked
 *   5. device not linked, for a call that needs a linked device -> device-unlinked
 * A revoked device answers `unauthorized` here: the HTTP path answers 410 `cloud-deleted` for it before any
 * store call (`deviceBySecretHash`), so the store never needs its own revoked-device answer.
 */
const unauthorized = { code: 'unauthorized' };
const accountLinked = { code: 'account-linked' };
const deviceUnlinked = { code: 'device-unlinked' };
const unavailable = expect.any(CloudUnavailableError);

/** The account-bound calls: `write` needs a linked device, the others do not. */
const callers = {
  authorize: (f: Harness, proof: AccountProof, device: string) => f.store.accounts.authorize(proof, device),
  read: (f: Harness, proof: AccountProof, device: string) => f.store.accounts.read(proof, device),
  poll: (f: Harness, proof: AccountProof, device: string) => f.store.accounts.poll(proof, device, { account: null, device: 0, linked: false }),
  replay: (f: Harness, proof: AccountProof, device: string) => f.store.replays.putAccount(proof, device, 'r', { names: ['A', 'B'] }),
  tournamentOpen: (f: Harness, proof: AccountProof, device: string) => f.store.tournaments.openBracket(proof, device, { id: '00000000-0000-4000-8000-000000002002', format: 'single', players: 4, at: proof.now() }),
  tournamentRegister: (f: Harness, proof: AccountProof, device: string) => f.store.tournaments.register(proof, device, { profileId: 'p', bracketId: '00000000-0000-4000-8000-000000002002', matches: [], at: proof.now() }),
  write: (f: Harness, proof: AccountProof, device: string) => f.store.accounts.write(proof, device, collection(9), 1, limits),
};
const unlinkedOk = ['authorize', 'read', 'poll', 'replay', 'tournamentOpen', 'tournamentRegister'] as const;
const all = [...unlinkedOk, 'write'] as const;

const journal = (): DeletionJournal => { const intents: DeletionIntent[] = []; return { read: async () => [...intents], append: async i => { intents.push(i); } }; };
const link = (f: Harness, device = f.device, proof = f.proof) => f.store.accounts.select(proof, device, { local: collection(1), accountRevision: 0, deviceRevision: 0, choice: 'local' }, limits);
/** Deletes the harness account; `halt` stops it after the fence commit, so the account stays pending. */
async function remove(f: Harness, halt: boolean): Promise<void> {
  f.store.deletions.bindAuth?.(f.auth.memoryDeletion!);
  const grant = 'delete-grant';
  expect(await f.auth.issueDeletion(grant, f.proof, f.proof.now() + 100000)).not.toBeNull();
  const done = f.store.deletions.delete(f.proof, grant, journal(), halt ? { beforePurge: async () => { throw new Error('halt after fence'); } } : {});
  if (halt) await expect(done).rejects.toBeInstanceOf(DeletionPendingError); else await done;
}

export function storeAuthorizationContract(name: string, make: () => Promise<Harness>): void {
  contractSuite(`1509 ${name} store authorization order`, () => {
    it('passes every caller on a live session and its own linked device', async () => {
      const f = await make(); await link(f);
      for (const c of all) await callers[c](f, f.proof, f.device);
    });

    it('1. a deleted account answers unauthorized on its own former device', async () => {
      const f = await make(); await link(f); await remove(f, false);
      for (const c of all) await expect(callers[c](f, f.proof, f.device), c).rejects.toMatchObject(unauthorized);
    });

    it('2. a pending deletion answers cloud-unavailable before a dead session, a foreign or an unlinked device', async () => {
      const f = await make(); await link(f);
      const foreign = await f.other(); const theirs = await f.store.createDevice('device-foreign'); await link(f, theirs, foreign);
      const unlinked = await f.store.createDevice('device-unlinked');
      await remove(f, true);
      for (const c of all) await expect(callers[c](f, f.proof, f.device), c).rejects.toEqual(unavailable);
      for (const c of all) await expect(callers[c](f, f.proof, theirs), `${c} foreign`).rejects.toEqual(unavailable);
      await expect(callers.write(f, f.proof, unlinked), 'write unlinked').rejects.toEqual(unavailable);
      f.advance(200000);
      for (const c of all) await expect(callers[c](f, f.proof, f.device), `${c} dead session`).rejects.toEqual(unavailable);
    });

    it('3. a revoked device answers unauthorized, also to another live account', async () => {
      const f = await make(); await link(f); await remove(f, false);
      const live = await f.other();
      for (const c of all) await expect(callers[c](f, live, f.device), c).rejects.toMatchObject(unauthorized);
    });

    it('3. a dead session answers unauthorized before a foreign or an unlinked device', async () => {
      const f = await make();
      const foreign = await f.other(); const theirs = await f.store.createDevice('device-foreign'); await link(f, theirs, foreign);
      const dead = { ...f.proof, sessionHash: 'no-such-session' };
      for (const c of all) await expect(callers[c](f, dead, f.device), c).rejects.toMatchObject(unauthorized);
      for (const c of all) await expect(callers[c](f, dead, theirs), `${c} foreign`).rejects.toMatchObject(unauthorized);
      f.advance(200000);
      for (const c of all) await expect(callers[c](f, f.proof, f.device), `${c} expired`).rejects.toMatchObject(unauthorized);
    });

    it('3. a missing device answers unauthorized on a live session', async () => {
      const f = await make(); const missing = '00000000-0000-4000-8000-000000000000';
      for (const c of all) await expect(callers[c](f, f.proof, missing), c).rejects.toMatchObject(unauthorized);
    });

    it('4. a device linked to another account answers account-linked, before the unlinked check', async () => {
      const f = await make(); await link(f);
      const foreign = await f.other();
      for (const c of all) await expect(callers[c](f, foreign, f.device), c).rejects.toMatchObject(accountLinked);
    });

    it('5. an unlinked device answers device-unlinked only to a call that needs a linked device', async () => {
      const f = await make();
      await expect(callers.write(f, f.proof, f.device)).rejects.toMatchObject(deviceUnlinked);
      for (const c of unlinkedOk) await callers[c](f, f.proof, f.device);
    });
  });
}
