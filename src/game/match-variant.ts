import type { MatchVariant, Session } from './state';

/** The variant the current match plays (#1824): only a bot match has one; every other mode plays without. */
export function botVariant(s: Pick<Session, 'mode' | 'matchVariant'>): MatchVariant | null {
  return s.mode === 'bot' ? s.matchVariant : null;
}

/** Ordinary mode selection and leaving the match discard the variant; the saved settings stay untouched. */
export function clearMatchVariant(s: Pick<Session, 'matchVariant'>): void {
  s.matchVariant = null;
}
