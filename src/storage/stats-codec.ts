import { newProfileStats } from '../profile/model';
import type { ProfileStats } from '../config/types';
import { LINK_JOIN_CAP } from '../profile/stats';

/** Whole number >= 0; anything else (negative, NaN, Infinity, non-numeric) becomes 0. */
function wholeNonNeg(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; }

/** Stored fields merged over defaults (lenient, except the economy fields `gold`/`xp`, clamped to integers >= 0). */
export function normStats(raw: unknown): ProfileStats {
  const st = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.assign(newProfileStats(), raw) : newProfileStats();
  st.gold = wholeNonNeg(st.gold); st.xp = wholeNonNeg(st.xp);
  // Optional and absent until used, so stats stored before the invite achievement re-encode byte for byte.
  if (typeof st.inviteToken !== 'string') delete st.inviteToken;
  if (Array.isArray(st.linkJoins)) st.linkJoins = [...new Set(st.linkJoins.filter((h): h is string => typeof h === 'string'))].slice(-LINK_JOIN_CAP); else delete st.linkJoins;
  return st;
}

/** Defaults for absent, corrupt or non-object input. */
export function decodeStats(raw: string | null): ProfileStats {
  try { return normStats(JSON.parse(raw || 'null')); } catch { return newProfileStats(); }
}

export function encodeStats(s: ProfileStats): string { return JSON.stringify(s); }
