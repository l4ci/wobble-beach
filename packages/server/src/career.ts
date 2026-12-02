import type { MatchStoredRules, VerifiedResult } from '@wobble/shared';
import { careerIndex, careerOpponent, clampCareerStep, ECONOMY_VERSION, type CareerOpponent } from '@wobble/shared/match';
import type { LedgerBalance, LedgerEntry } from './ledger';

/**
 * The career ladder on the server (#1725). A career ticket is a plain bot ticket that names an opponent of the shared ladder
 * (`src/data/career.ts`). The server's career step of a profile is the higher of the step its stored save holds (raised only by
 * the save choice of a kept local save, never by a write while the economy is live) and the step its verified wins reached; it
 * never falls. Gold is paid once per opponent, receipt `career:<opponentId>`, and only for a verified win over the opponent
 * that was the next one when its ticket was issued, so a step that arrived through a save pays nothing.
 */

/** What the store keeps of a career ticket: the opponent, and whether it was the profile's next opponent at issue. */
export interface TicketCareer { id: string; next: boolean }

/**
 * Books the career gold of one closing (memory store): `earned` are the opponents of the profile's verified wins over the then
 * next opponent, the closing ticket's own included. Books nothing while the economy is not live (switch and open epoch).
 */
export interface CareerBooker { book(accountId: string, profileId: string, earned: readonly string[], at: number): void }

/** The receipt of an opponent's first-win gold: the ledger's unique key pays it once per profile. */
export const careerReceipt = (opponentId: string): string => `career:${opponentId}`;
/** The opponent of a career receipt; null for any other ticket id. */
export const careerOfReceipt = (ticketId: string | null): string | null => (ticketId?.startsWith('career:') ? ticketId.slice('career:'.length) : null);

/**
 * The rules a career ticket plays, from the opponent's record: its level, `['classic', <its personality>]`, its custom rules, one
 * set, Turbo off. Null when the requested rules differ from the record in any of these, so the re-simulation always plays the record.
 */
export function careerRules(o: CareerOpponent, asked: MatchStoredRules): MatchStoredRules | null {
  const custom = { ...o.rules };
  const personality = asked.personality ?? ['classic', 'classic'];
  const same = asked.mode === 'bot' && asked.level === o.level && asked.turbo === false && asked.setsMode === 1
    && personality[0] === 'classic' && personality[1] === o.personality
    && (Object.keys(custom) as (keyof typeof custom)[]).every(k => asked.custom[k] === custom[k]);
  return same ? { mode: 'bot', turbo: false, setsMode: 1, level: o.level, personality: ['classic', o.personality], custom } : null;
}

/** The server's step from the stored save's `careerStep` (anything unreadable is 0) and the opponents of the profile's verified wins. */
export function careerStepOf(saved: unknown, won: readonly string[]): number {
  let step = typeof saved === 'number' && Number.isFinite(saved) ? clampCareerStep(saved) : 0;
  for (const id of won) step = Math.max(step, careerIndex(id) + 1);
  return step;
}

/** Issue check: the opponent's ladder position against the step. Locked beyond the next opponent; `next` exactly at it. */
export function careerAdmission(id: string, step: number): { kind: 'ok'; career: TicketCareer } | { kind: 'career-locked' } {
  const index = careerIndex(id);
  return index > step ? { kind: 'career-locked' } : { kind: 'ok', career: { id, next: index === step } };
}

/** A verified win of the career seat: seat 0 won a finished log; AFK and departure endings are no win of a bot match. */
export const careerWon = (result: VerifiedResult): boolean => result.winner === 0 && result.ending === undefined;

/**
 * The career gold one closing books while the economy is live: every opponent of `earned` (verified wins over the then next
 * opponent, the closing ticket's own included) that `entries` (the account's ledger rows) has not paid on `profileId` yet.
 * So the first career match after the switch pays all that waited; an opponent is never paid twice.
 */
export function careerEntriesOf(accountId: string, profileId: string, earned: readonly string[], entries: readonly LedgerEntry[], at: number): LedgerEntry[] {
  const paid = new Set(entries.filter(e => e.source === 'career' && e.profileId === profileId).map(e => careerOfReceipt(e.ticketId)));
  const out: LedgerEntry[] = [];
  for (const id of new Set(earned)) {
    const o = careerOpponent(id);
    if (!o || paid.has(id)) continue;
    out.push({ ticketId: careerReceipt(id), accountId, profileId, source: 'career', gold: o.firstWinGold, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: at });
  }
  return out;
}

/** The balance after career entries: their gold counts as paid and as earned, as the invite reward's does. */
export function careerBalance(b: LedgerBalance, entries: readonly LedgerEntry[]): LedgerBalance {
  const gold = entries.reduce((n, e) => n + e.gold, 0);
  return { ...b, gold: b.gold + gold, goldEarned: b.goldEarned + gold };
}
