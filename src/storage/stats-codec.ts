import { newProfileStats } from '../profile/model';
import type { ProfileStats } from './types';

/** Defaults for absent, corrupt or non-object input; otherwise the stored fields merged over defaults (lenient, no clamping). */
export function decodeStats(raw: string | null): ProfileStats {
  try {
    const o = JSON.parse(raw || 'null');
    return o && typeof o === 'object' && !Array.isArray(o) ? Object.assign(newProfileStats(), o) : newProfileStats();
  } catch { return newProfileStats(); }
}

export function encodeStats(s: ProfileStats): string { return JSON.stringify(s); }
