import type { AdminAccounts, AdminStats } from '../../admin';

/** The fields the admin screen reads unconditionally; `rooms` is optional on the wire. */
export const isAdminStats = (v: unknown): v is AdminStats => {
  const s = v as Partial<AdminStats> | null;
  return !!s && typeof s.asOf === 'string' && !!s.accounts && !!s.devices && !!s.storage;
};

/** Canonical UUID and millisecond ISO UTC values; no untrusted text reaches date rendering. */
export const isAdminAccountId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const isAdminTimestamp = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export const isAdminAccounts = (v: unknown): v is AdminAccounts => {
  const s = v as Partial<AdminAccounts> | null;
  return !!s && isAdminTimestamp(s.asOf) && Array.isArray(s.accounts) && s.accounts.length <= 50
    && s.accounts.every(a => !!a && isAdminAccountId(a.accountId) && (a.lastOnlineAt === null || isAdminTimestamp(a.lastOnlineAt))
      && (a.deviceCount === undefined || (Number.isSafeInteger(a.deviceCount) && a.deviceCount >= 0)))
    && (s.nextCursor === null || (typeof s.nextCursor === 'string' && s.nextCursor.length > 0 && s.nextCursor.length <= 100));
};
