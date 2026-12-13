import type { AdminAccounts } from '@wobble/shared';
import { isAdminAccountId, isAdminTimestamp } from '@wobble/shared/protocol';

export type AdminAccountRow = AdminAccounts['accounts'][number];
export type AdminAccountName = Pick<AdminAccountRow, 'name' | 'publicId' | 'hidden'>;
export type AdminAccountCursor = Pick<AdminAccountRow, 'accountId' | 'lastOnlineAt'>;
export const ADMIN_ACCOUNT_PAGE_SIZE = 50;

/** Cursor carries ordering values, not an offset or a database lookup: deletion of its account is harmless. */
export function parseAdminAccountCursor(value: string): AdminAccountCursor | null {
  const parts = value.split(',');
  if (parts.length !== 2 || !isAdminAccountId(parts[1]) || (parts[0] !== 'unknown' && !isAdminTimestamp(parts[0]))) return null;
  return { accountId: parts[1], lastOnlineAt: parts[0] === 'unknown' ? null : parts[0] };
}

/** Lexical UUID order matches PostgreSQL UUID order; timestamps are canonical UTC ISO strings. */
export function compareAdminAccounts(a: AdminAccountCursor, b: AdminAccountCursor): number {
  if (a.lastOnlineAt !== b.lastOnlineAt) {
    if (a.lastOnlineAt === null) return 1;
    if (b.lastOnlineAt === null) return -1;
    return a.lastOnlineAt > b.lastOnlineAt ? -1 : 1;
  }
  return a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0;
}

export function adminAccountPage(rows: AdminAccountRow[]): Omit<AdminAccounts, 'asOf'> {
  const accounts = rows.slice(0, ADMIN_ACCOUNT_PAGE_SIZE), last = accounts.at(-1);
  return { accounts, nextCursor: rows.length > ADMIN_ACCOUNT_PAGE_SIZE && last ? `${last.lastOnlineAt ?? 'unknown'},${last.accountId}` : null };
}
