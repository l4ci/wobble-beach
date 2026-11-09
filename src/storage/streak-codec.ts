import type { Streak } from '../config/types';

/** Zwei nichtnegative ganze Zahlen; sonst null. Einzige Streak-Regel für lokale Loads und Sync-Dokumente. */
export function parseStreak(raw: unknown): Streak | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { cur, best } = raw as Record<string, unknown>;
  if (!Number.isInteger(cur) || (cur as number) < 0 || !Number.isInteger(best) || (best as number) < 0) return null;
  return { cur: cur as number, best: best as number };
}

/** Ungültig oder fehlend ergibt `{ cur: 0, best: 0 }`. */
export function decodeStreak(raw: unknown): Streak {
  return parseStreak(raw) ?? { cur: 0, best: 0 };
}
