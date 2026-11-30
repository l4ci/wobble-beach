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
