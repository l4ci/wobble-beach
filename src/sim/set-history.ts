import type { Side } from './types';

/** Ordered canonical participant identities, with one slot per possible set. Never infer order from aggregate wins. */
export function setHistory(maxSets: number, scores: readonly (readonly [number, number])[]): (Side | null)[] {
  if (!Number.isInteger(maxSets) || maxSets <= 1) return [];
  return Array.from({ length: maxSets }, (_, i) => {
    const score = scores[i];
    if (!score || !score.every(n => Number.isFinite(n) && n >= 0) || score[0] === score[1]) return null;
    return score[0] > score[1] ? 0 : 1;
  });
}
