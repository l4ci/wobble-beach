import type { OnlineEndReason, OnlineView } from './online-view';

export type OnlineCountedResult = { readonly reason: OnlineEndReason | null } & (
  | { readonly kind: 'departure' | 'afk' | 'forfeit' | 'court'; readonly winner: 0 | 1 }
  | { readonly kind: 'uncounted'; readonly winner: null }
);

/** The end's own winner takes priority; the court counts only after its deciding checkpoint settled. */
export function countedOnlineResult(
  v: Pick<OnlineView, 'endReason' | 'departureEnd' | 'afkEnd' | 'forfeitWinner'>,
  courtWinner: 0 | 1 | null,
): OnlineCountedResult {
  const reason = v.endReason ?? null;
  let court: 0 | 1 | null = null;
  // Classify every reason, including those without a winner record. A new end kind needs an explicit choice here.
  switch (reason) {
    case 'over': court = courtWinner; break;
    case 'forfeit': case 'scoreless': case 'simultaneous': case 'afk': case 'desync':
    case 'abandoned': case 'disconnected': case 'left': case 'gaveUp': case 'peerGaveUp': case null: break;
    default: { const unclassified: never = reason; return unclassified; }
  }
  if (v.departureEnd) return { reason, kind: 'departure', winner: v.departureEnd.winner };
  if (v.afkEnd) return v.afkEnd.kind === 'scored'
    ? { reason, kind: 'afk', winner: v.afkEnd.winner }
    : { reason, kind: 'uncounted', winner: null };
  if (v.forfeitWinner != null) return { reason, kind: 'forfeit', winner: v.forfeitWinner };
  return court === null ? { reason, kind: 'uncounted', winner: null } : { reason, kind: 'court', winner: court };
}
