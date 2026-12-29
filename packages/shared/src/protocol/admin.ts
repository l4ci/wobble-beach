import { boardName } from './board';
import { isPublicId } from './profile';
import { isPlaytestNumbers, isPlaytestSet, isPlaytestSetNo, isPlaytestVotes, PLAYTEST_COMMENT_MAX, PLAYTEST_DEVICES, PLAYTEST_MATCHES, PLAYTEST_VOTE_MOVES } from './playtest';
import type { AdminAccounts, AdminBotDay, AdminPlaytest, AdminPlaytestNumbers, AdminPlaytestNumbersWrite, AdminStats } from '../../admin';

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

export const ADMIN_PLAYTEST_COMMENTS = 50;
const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
/** Thumbs per move and matches by bot or online. */
const isCounts = (s: Partial<Pick<AdminPlaytest, 'moves' | 'matches'>>): boolean => !!s.moves && PLAYTEST_VOTE_MOVES.every(m => isCount(s.moves![m]?.up) && isCount(s.moves![m]?.down))
  && !!s.matches && PLAYTEST_MATCHES.every(m => isCount(s.matches![m]));
export const isAdminPlaytest = (v: unknown): v is AdminPlaytest => {
  const s = v as Partial<AdminPlaytest> | null;
  return !!s && isAdminTimestamp(s.asOf) && typeof s.votesOn === 'boolean' && isCount(s.players)
    && isCounts(s)
    && Array.isArray(s.comments) && s.comments.length <= ADMIN_PLAYTEST_COMMENTS
    && s.comments.every(c => !!c && typeof c.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(c.day) && PLAYTEST_DEVICES.includes(c.device) && PLAYTEST_MATCHES.includes(c.mode)
      && isPlaytestVotes(c.votes) && typeof c.comment === 'string' && c.comment.length <= PLAYTEST_COMMENT_MAX)
    && (s.nextCursor === null || (typeof s.nextCursor === 'string' && /^\d{1,15}-\d{1,6}$/.test(s.nextCursor)));
};

export const isAdminPlaytestNumbers = (v: unknown): v is AdminPlaytestNumbers => {
  const s = v as Partial<AdminPlaytestNumbers> | null;
  return !!s && isAdminTimestamp(s.asOf) && isPlaytestSet(s.active)
    && Array.isArray(s.log) && s.log.every(l => !!l && isPlaytestSetNo(l.set) && isPlaytestNumbers(l.numbers) && isAdminTimestamp(l.at)
      && (l.accountId === null || isAdminAccountId(l.accountId)) && (l.name === null || boardName(l.name) !== null))
    && Array.isArray(s.sets) && s.sets.every(x => !!x && (x.set === null || isPlaytestSetNo(x.set)) && isCount(x.players) && isCounts(x));
};
export const isAdminPlaytestNumbersWrite = (v: unknown): v is AdminPlaytestNumbersWrite => {
  const s = v as Partial<AdminPlaytestNumbersWrite> | null;
  return !!s && typeof s === 'object' && Object.keys(s).length === 2 && isPlaytestNumbers(s.numbers) && isPlaytestSetNo(s.from);
};
