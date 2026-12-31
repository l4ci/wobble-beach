/**
 * The time budget of a player profile for offline matches (#3168): against a bot, two players on one device, local tournament.
 * The booked matches that started in any span up to now may together hold at most `profileDevices` times that span, with the slack
 * of the check of one match, so it fits a player with that many devices. A result over the budget is not refused: the answer is
 * `waits` (busy, send again) and nothing is written, so it is booked once enough time has passed. A match of two profiles counts
 * for both. The limits are in `EndingLimits`; both stores call this under the account's lock.
 */
import { matchStartOf, tickHz, type EndingLimits } from './match-endings';
import type { CommitStep, StoredTicket } from './match-store';

/** A booked offline match of a profile: when it started and how long its play was. */
export interface BookedMatch { startedAt: number; ms: number }

export const playMs = (ticks: number, rules: StoredTicket['rules']): number => ticks * 1000 / tickHz(rules);

/** The profiles whose budget `step` would use: none unless it books an offline match. */
export const budgetProfiles = (t: StoredTicket, step: CommitStep): string[] =>
  t.mode === 'online' || step.act !== 'write' || step.patch.status !== 'settled' || !step.patch.result
    ? [] : [...new Set([t.profileId, t.opponentProfileId].filter((p): p is string => p !== null))];

/** The start from which a store must give a profile's booked matches, for a match that started at `startedAt`. */
export const budgetSince = (startedAt: number, now: number, lim: EndingLimits): number => Math.min(startedAt, now - lim.budgetLookbackMs);

/** Whether `next` fits beside `booked`: every span that holds it, from the start of one of the matches until `now`. */
export function fitsBudget(booked: readonly BookedMatch[], next: BookedMatch, now: number, lim: EndingLimits): boolean {
  const allowanceMs = lim.allowanceTicks * 1000 / 60;
  let held = 0;
  return [...booked, next].sort((a, b) => b.startedAt - a.startedAt).every(m => {
    held += m.ms;
    // A span that starts after `next` does not hold it: nothing about it changes.
    return m.startedAt > next.startedAt || held <= lim.profileDevices * Math.max(0, now - m.startedAt) * lim.rateSlack + allowanceMs;
  });
}

/** `step`, or `waits` when a profile's budget has no room yet. `booked`: the matches of each of `budgetProfiles`, from `budgetSince`. */
export function inBudget(step: CommitStep, t: StoredTicket, booked: readonly (readonly BookedMatch[])[], now: number, lim: EndingLimits): CommitStep {
  if (step.act !== 'write' || !step.patch.result) return step;
  const next = { startedAt: matchStartOf(t) ?? t.issuedAt, ms: playMs(step.patch.result.ticks, t.rules) };
  return booked.every(b => fitsBudget(b, next, now, lim)) ? step : { act: 'reply', result: { kind: 'waits' } };
}
