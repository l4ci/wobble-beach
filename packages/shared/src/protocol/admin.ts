import { boardName } from './board';
import { isPublicId } from './profile';
import type { AdminAccounts, AdminBotDay, AdminStats } from '../../admin';

/** The fields the admin screen reads unconditionally; `rooms` is optional on the wire. */
export const isAdminStats = (v: unknown): v is AdminStats => {
  const s = v as Partial<AdminStats> | null;
  return !!s && typeof s.asOf === 'string' && !!s.accounts && !!s.devices && !!s.storage;
};

/** The optional `bots` section (#2159); the client shows a malformed one as unavailable, never as counts. */
export const isAdminBots = (v: unknown): v is NonNullable<AdminStats['bots']> => {
  if (!v || typeof v !== 'object') return false;
  const b = v as Partial<NonNullable<AdminStats['bots']>>;
  if (b.window !== 'utc-days' || !Number.isSafeInteger(b.minMatches) || b.minMatches! < 1
    || !Array.isArray(b.days) || b.days.length > 30 * 6 * 3) return false;
  const groups = new Set<string>();
  return b.days.every((value: unknown) => {
    if (!value || typeof value !== 'object') return false;
    const row = value as Partial<AdminBotDay>;
    if (typeof row.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)
      || !Number.isFinite(Date.parse(row.day)) || new Date(row.day).toISOString().slice(0, 10) !== row.day
      || !['classic', 'wall', 'smasher', 'lobber', 'trickster', 'sprinter'].includes(row.personality!)
      || !Number.isInteger(row.level) || row.level! < 0 || row.level! > 2
      || !Number.isSafeInteger(row.matches) || row.matches! < 1
      || !Number.isSafeInteger(row.playerWins) || row.playerWins! < 0 || row.playerWins! > row.matches!) return false;
    const key = `${row.day}:${row.personality}:${row.level}`;
    if (groups.has(key)) return false;
    groups.add(key); return true;
  });
};

/** Canonical UUID and millisecond ISO UTC values; no untrusted text reaches date rendering. */
export const isAdminAccountId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const isAdminTimestamp = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export const isAdminAccounts = (v: unknown): v is AdminAccounts => {
  const s = v as Partial<AdminAccounts> | null;
  return !!s && isAdminTimestamp(s.asOf) && Array.isArray(s.accounts) && s.accounts.length <= 50
    && s.accounts.every(a => !!a && isAdminAccountId(a.accountId) && (a.lastOnlineAt === null || isAdminTimestamp(a.lastOnlineAt))
      && (a.deviceCount === undefined || (Number.isSafeInteger(a.deviceCount) && a.deviceCount >= 0))
      && ((a.name === undefined && a.publicId === undefined && a.hidden === undefined)
        || (boardName(a.name) !== null && isPublicId(a.publicId) && typeof a.hidden === 'boolean')))
    && (s.nextCursor === null || (typeof s.nextCursor === 'string' && s.nextCursor.length > 0 && s.nextCursor.length <= 100));
};
