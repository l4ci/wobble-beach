import type { Streak } from '../config/types';

/** Two non-negative integers; else null. The single streak rule for local loads and sync documents. */
export function parseStreak(raw: unknown): Streak | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { cur, best } = raw as Record<string, unknown>;
  if (!Number.isInteger(cur) || (cur as number) < 0 || !Number.isInteger(best) || (best as number) < 0) return null;
  return { cur: cur as number, best: best as number };
}

/** Invalid or missing gives `{ cur: 0, best: 0 }`. */
export function decodeStreak(raw: unknown): Streak {
  return parseStreak(raw) ?? { cur: 0, best: 0 };
}
