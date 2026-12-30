import type { FeedbackRating } from '@wobble/shared/protocol';
import { KEYS } from '../storage/keys';

/** The first question comes with this many finished matches, played on this many days. */
export const ASK_AFTER_MATCHES = 10, ASK_AFTER_DAYS = 2;
/** After a question, answered or not, and after a rating sent without one. */
export const ASK_PAUSE_DAYS = 120;
const DAY_MS = 86_400_000;

type Kv = { get(key: string): string | null; set(key: string, value: string): void };
/** `days`: days with a finished match, up to the number needed; `last`: the latest of them; `asked`: the time of the last question or rating. */
interface Kept { matches: number; days: number; last: string; asked: number | null }
const count = (v: unknown): number => Number.isSafeInteger(v) && (v as number) > 0 ? v as number : 0;
function read(kv: Kv): Kept {
  let v: Partial<Record<keyof Kept, unknown>> | null = null;
  try { v = JSON.parse(kv.get(KEYS.ratingAsk) ?? 'null') as typeof v; } catch { /* unreadable: starts over */ }
  return { matches: count(v?.matches), days: count(v?.days), last: typeof v?.last === 'string' ? v.last : '', asked: count(v?.asked) || null };
}
/** The player rated the game in the form: the next question waits as after an answer. */
export function noteRated(kv: Kv, now: Date): void {
  try { kv.set(KEYS.ratingAsk, JSON.stringify({ ...read(kv), asked: now.getTime() })); } catch { /* full: the rating was sent all the same */ }
}

export interface RatingAnswer { rate(rating: FeedbackRating): void; later(): void }
export interface RatingAskDeps {
  kv: Kv;
  now(): Date;
  /** Whether the server takes messages; null without an answer. */
  open(): Promise<boolean | null>;
  /** The player wants prompts at all (not in Purist). */
  wanted(): boolean;
  /** The home screen is in view and nothing else asks there. */
  free(): boolean;
  /** Opens the form with this rating. */
  rate(rating: FeedbackRating): void;
  /** Fetches the card; the result puts it on the home screen. */
  load(): Promise<(answer: RatingAnswer) => { remove(): void }>;
}

/** When the game asks for a rating by itself (#3096): on the home screen after a finished match, rarely, and once per pause. */
export function createRatingAsk(d: RatingAskDeps) {
  /** The record of a page that cannot store. */
  let own: Kept | null = null;
  const kept = (): Kept => own ?? read(d.kv);
  function keep(change: Partial<Kept>): void {
    const next = { ...kept(), ...change };
    try { d.kv.set(KEYS.ratingAsk, JSON.stringify(next)); } catch { own = next; }
  }
  /** The match the question belongs to: an answer of the server that comes after the next start is too late. */
  let turn = 0;
  let waiting: Awaited<ReturnType<RatingAskDeps['load']>> | null = null;
  let card: { remove(): void; at: number } | null = null;

  function due(): boolean {
    const { matches, days, asked } = kept();
    return matches >= ASK_AFTER_MATCHES && days >= ASK_AFTER_DAYS && (asked === null || d.now().getTime() - asked >= ASK_PAUSE_DAYS * DAY_MS);
  }
  function close(): void { card?.remove(); card = null; }
  function homeShown(): void {
    if (card && kept().asked !== card.at) close();   // rated in the form meanwhile
    if (!waiting || !d.free()) return;
    const mount = waiting, at = d.now().getTime();
    waiting = null;
    // The pause begins now: a player who plays on without an answer is not asked again after the next match.
    keep({ asked: at });
    card = { at, ...mount({ rate(rating) { close(); d.rate(rating); }, later: close }) };
  }
  return {
    /** A match began: the question goes. */
    started(): void { turn++; waiting = null; close(); },
    /** A match was played to its end. */
    async finished(): Promise<void> {
      const { matches, days, last } = kept(), now = d.now(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
      keep({ matches: matches + 1, ...(today === last ? {} : { days: Math.min(days + 1, ASK_AFTER_DAYS), last: today }) });
      if (!due() || !d.wanted()) return;
      const mine = turn;
      if (await d.open() !== true) return;
      const mount = await d.load().catch(() => null);   // the next match tries again
      if (mine !== turn || !mount) return;
      waiting = mount;
      homeShown();
    },
    /** The home screen came into view. */
    homeShown,
  };
}
export type RatingAsk = ReturnType<typeof createRatingAsk>;
