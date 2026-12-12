import { expect, expectTypeOf, it } from 'vitest';
import { memoryWorld } from '../src/memory-world';
import type { AuthStore } from '../src/auth-store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { DeletionPendingError, type DeletionJournal } from '../src/deletion-store';
import type { DeletionIntent } from '../src/deletion-journal';
import { CloudDeletedError, CloudUnavailableError } from '../src/store';

expectTypeOf<Extract<keyof AuthStore, 'isSessionLive' | 'memoryDeletion'>>().toEqualTypeOf<never>();

async function fixture() {
  const world = memoryWorld();
  await world.auth.issue({ hash: 'grant', email: 'world@example.com', accountId: null, expiresAt: 200, requestHash: 'r' }, 100);
  const account = (await world.auth.redeem('grant', { hash: 'session', csrfHash: 'csrf', now: 100, idleMs: 100, absoluteMs: 200, requestHash: 'r' }))!;
  const proof: AccountProof = { accountId: account.accountId, sessionHash: 'session', now: () => 100 };
  const device = await world.store.createDevice('device');
  return { ...world, proof, device };
}

it('2233 authorizes directly after construction and observes session revocation without routes', async () => {
  const { store, auth, proof, device } = await fixture();
  await expect(store.accounts.authorize(proof, device)).resolves.toBeUndefined();
  await auth.revoke(proof.sessionHash);
  await expect(store.accounts.authorize(proof, device)).rejects.toMatchObject({ code: 'unauthorized' });
});

it('2233 counts linked devices in auth reads without routes', async () => {
  const { store, auth, proof, device } = await fixture();
  expect((await auth.accountsPage(null)).accounts[0]?.deviceCount).toBe(0);
  await expect(store.accounts.select(proof, device, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }, limits)).resolves.toEqual({ collection: [], revision: 1 });
  expect((await auth.accountsPage(null)).accounts[0]?.deviceCount).toBe(1);
});

it('2233 deletes auth and document state through the prewired deletion store without routes', async () => {
  const { store, auth, proof, device } = await fixture();
  await store.accounts.select(proof, device, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }, limits);
  const intents: DeletionIntent[] = [];
  const journal: DeletionJournal = { read: async () => [...intents], append: async intent => { intents.push(intent); } };
  await auth.issueDeletion('delete', proof, 200);
  await expect(store.deletions.delete(proof, 'delete', journal)).resolves.toBeUndefined();
  expect(intents).toEqual([{ accountId: proof.accountId, deviceHashes: ['device'] }]);
  expect(await auth.session('session', 100, 100)).toBeNull();
  expect(await auth.accountByEmail('world@example.com')).toBeNull();
  await expect(store.deviceBySecretHash('device')).rejects.toBeInstanceOf(CloudDeletedError);
});

it('2233 shares the pending deletion fence and reconciles it without routes', async () => {
  const { store, auth, proof, device } = await fixture();
  await store.accounts.select(proof, device, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }, limits);
  const intents: DeletionIntent[] = [];
  const journal: DeletionJournal = { read: async () => [...intents], append: async intent => { intents.push(intent); } };
  await auth.issueDeletion('delete', proof, 200);
  await expect(store.deletions.delete(proof, 'delete', journal, { beforePurge: async () => { throw new Error('stop after fence'); } })).rejects.toBeInstanceOf(DeletionPendingError);
  await expect(store.accounts.read(proof, device)).rejects.toBeInstanceOf(CloudUnavailableError);
  await expect(store.deviceBySecretHash('device')).rejects.toBeInstanceOf(CloudUnavailableError);
  expect((await auth.stats(100)).total).toBe(0);
  await store.deletions.reconcile(journal);
  expect(await auth.accountByEmail('world@example.com')).toBeNull();
  await expect(store.accounts.authorize(proof, device)).rejects.toMatchObject({ code: 'unauthorized' });
});

it('2233 keeps independent worlds isolated', async () => {
  const { auth, proof } = await fixture();
  const other = memoryWorld();
  const device = await other.store.createDevice('device');
  await expect(other.store.accounts.authorize(proof, device)).rejects.toMatchObject({ code: 'unauthorized' });
  expect(await other.auth.accountByEmail('world@example.com')).toBeNull();
  expect(await auth.session(proof.sessionHash, 100, 100)).not.toBeNull();
});
