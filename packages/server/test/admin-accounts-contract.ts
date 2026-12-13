import { expect } from 'vitest';
import type { AuthStore } from '../src/auth-store';

/** Shared parity check for the real memory and PostgreSQL read paths. */
export async function verifyAdminAccounts(auth: AuthStore) {
  const rows: Array<{ accountId: string; lastOnlineAt: string | null; deviceCount: number }> = [];
  const now = Date.UTC(2026, 10, 13);
  for (let i = 0; i < 104; i++) {
    const email = `page${i}@example.com`;
    await auth.issue({ hash: email, email, accountId: null, expiresAt: now + 1000, requestHash: 'r' }, now);
    const a = (await auth.redeem(email, { hash: `session${i}`, now, csrfHash: 'csrf', idleMs: 1000, absoluteMs: 2000, requestHash: 'r' }))!;
    await auth.ensureTag(a.accountId);
    const last = i < 52 ? now - Math.floor(i / 3) * 1000 : null;
    if (last !== null) await auth.touch(a.accountId, last);
    rows.push({ accountId: a.accountId, lastOnlineAt: last === null ? null : new Date(last).toISOString(), deviceCount: 0 });
  }
  await auth.issue({ hash: 'pending-page', email: 'pending@example.com', accountId: null, expiresAt: now + 1000, requestHash: 'r' }, now);
  rows.sort((a, b) => a.lastOnlineAt === b.lastOnlineAt ? a.accountId.localeCompare(b.accountId) : a.lastOnlineAt === null ? 1 : b.lastOnlineAt === null ? -1 : b.lastOnlineAt.localeCompare(a.lastOnlineAt));
  const first = await auth.accountsPage(null);
  for (const row of first.accounts) expect(row).not.toHaveProperty('tag');
  expect(first.accounts).toEqual(rows.slice(0, 50)); expect(first.nextCursor).not.toBeNull();
  const { parseAdminAccountCursor } = await import('../src/admin-accounts');
  const second = await auth.accountsPage(parseAdminAccountCursor(first.nextCursor!));
  expect(second.accounts).toEqual(rows.slice(50, 100)); expect(second.nextCursor).not.toBeNull();
  const third = await auth.accountsPage(parseAdminAccountCursor(second.nextCursor!));
  expect(third).toEqual({ accounts: rows.slice(100), nextCursor: null });
  return { rows, first, second };
}

/** Published names only: a visibility-only row has a public id but has never published a name. */
export async function verifyAdminPublishedNames(store: import('../src/store').DocStore, auth: AuthStore) {
  const { accountHarness } = await import('./account-saves-contract');
  const f = await accountHarness(store, auth), other = await f.other();
  const secondDevice = await store.createDevice('device-hidden');
  await store.boardEntries.publish(f.proof, f.device, { profileId: 'published', name: 'Ada <Beach>', country: 'DE', chosen: false });
  const visible = (await auth.accountsPage(null)).accounts.find(a => a.accountId === f.proof.accountId)!;
  expect(visible).toMatchObject({ name: 'Ada <Beach>', publicId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), hidden: false });
  expect(Object.keys(visible).sort()).toEqual(['accountId', 'deviceCount', 'hidden', 'lastOnlineAt', 'name', 'publicId']);
  await store.boardEntries.setVisibility(other, secondDevice, 'private');
  expect((await auth.accountsPage(null)).accounts.find(a => a.accountId === other.accountId)).toEqual({ accountId: other.accountId, lastOnlineAt: null, deviceCount: 0 });
  await store.boardEntries.publish(other, secondDevice, { profileId: 'hidden', name: 'Hidden Bea', country: 'GB', chosen: true });
  expect((await auth.accountsPage(null)).accounts.find(a => a.accountId === other.accountId)).toMatchObject({ name: 'Hidden Bea', publicId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), hidden: true });
  await store.boardEntries.setVisibility(f.proof, f.device, 'private');
  expect((await auth.accountsPage(null)).accounts.find(a => a.accountId === f.proof.accountId)).toMatchObject({ name: 'Ada <Beach>', hidden: true });
}
