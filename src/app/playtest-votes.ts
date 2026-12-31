import { isMovesRules, MOVES_STANDARD, sameMoves, type MovesRules } from '../config/moves';
import type { InputDevice } from '../config/types';
import { KEYS } from '../storage/keys';
import type { PlaytestFeedback, PlaytestFeedbackPort } from '../ui/contracts/playtest';
import { isPlaytestSet, isPlaytestState, replaceControlChars, cutText, PLAYTEST_COMMENT_MAX, PLAYTEST_VOTE_MOVES, ROUTES, type PlaytestDevice, type PlaytestMatch, type PlaytestThumbs, type PlaytestVoteMessage } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

/** The card waits this long at most for the server's word on the votes. */
const ASK_MS = 2000, SEND_MS = 10_000;
/** An answer older than this is asked again before the next match: an admin may have changed the numbers of the moves (#3065). */
const FRESH_MS = 60_000;
/** After the first finished match, then after every third. */
const EVERY = 3;

export interface PlaytestVotesDeps {
  origin: string;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  kv: { get(key: string): string | null; set(key: string, value: string): void };
  newId(): string;
  /** What the player steers with now. */
  device(): InputDevice;
  /** The browser knows that it has no network: a vote would not leave this device. */
  offline(): boolean;
  /** Milliseconds, only for the age of an answer. */
  time(): number;
  /** The numbers new playtest matches use from now on; null: the standard ones, for a server that names none (#3065). */
  useNumbers(numbers: MoveSet | null): void;
}
type MoveSet = Exclude<MovesRules, 1>;
interface Active { no: number; numbers: MoveSet }
/** `id`: the number this device votes under, from its first try until its opinion is deleted. */
interface Kept extends PlaytestFeedback {
  id: string | null; played: number; mode: PlaytestMatch;
  /** The set the votes are about, and the set of the last match (#3065). 0: version 1, or a server that names none. Null: none played, or one the server has not named yet. */
  votedOn: number; playedOn: number | null;
  /** The last set the server named: the next visit starts from it, also without a network. */
  active: Active | null;
  /** Numbers of the last match that no known set has: a host may know a newer set than this device. Kept, so a reload does not move the opinion to another set. */
  unnamed: MovesRules | null;
}
/** Numbers this version can play; another version's set is ignored. */
const activeOf = (v: unknown): Active | null => isPlaytestSet(v) && isMovesRules(v.numbers) ? { no: v.no, numbers: v.numbers as MoveSet } : null;
const setNoOf = (v: unknown): number | null => Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : null;

const kindOf = (d: InputDevice): PlaytestDevice => d === 'touch' || d === 'tilt' ? 'touch' : d === 'gamepad' ? 'gamepad' : 'keyboard';
const thumbsOf = (v: unknown): PlaytestThumbs => {
  const of = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, out: PlaytestThumbs = {};
  for (const move of PLAYTEST_VOTE_MOVES) { const thumb = of[move]; if (thumb === 'up' || thumb === 'down') out[move] = thumb; }
  return out;
};
/** Line breaks stay; every other control character becomes a space, which is all the server accepts. */
// eslint-disable-next-line no-control-regex
const clean = (text: string): string => cutText(replaceControlChars(text.replace(/\r\n?/g, '\n'), ' ').trim(), PLAYTEST_COMMENT_MAX);

/** The player's opinion on the moves (#2982): when to ask, what this device said last, and the way to the server. Loads with the playtest card. */
export function createPlaytestVotes(d: PlaytestVotesDeps): PlaytestFeedbackPort {
  let kept: Kept = { id: null, votes: {}, comment: '', played: 0, mode: 'bot', votedOn: 0, playedOn: null, active: null, unnamed: null };
  let ask = false, blocked = false;
  /** The server's word; null until it came. */
  let open: boolean | null = null, online = false, asking: Promise<void> | null = null;
  let answeredAt = 0, stale = false;
  /** Sets seen in this visit: a match may have begun before a change. */
  const known: Active[] = [];
  /** The server answered and has no sets at all: every match there is played with the standard numbers. */
  let noSets = false;
  /** Other tabs write the same record, so every use starts from what is stored now; a page that cannot store keeps to its own copy. */
  function now(): Kept {
    if (blocked) return kept;
    try {
      const v = JSON.parse(d.kv.get(KEYS.playtest) ?? 'null') as Record<string, unknown> | null;
      if (typeof v !== 'object' || v === null) return kept;
      const played = Number.isSafeInteger(v.played) && (v.played as number) > 0 ? v.played as number : 0, mode = v.mode === 'online' ? 'online' : 'bot';
      // A record from before the sets (#3065) is about version 1.
      const rest: Pick<Kept, 'played' | 'mode' | 'votedOn' | 'playedOn' | 'active' | 'unnamed'> = { played, mode, votedOn: setNoOf(v.votedOn) ?? 0, playedOn: 'playedOn' in v ? setNoOf(v.playedOn) : played > 0 ? 0 : null, active: activeOf(v.active), unnamed: isMovesRules(v.unnamed) ? v.unnamed : null };
      return kept = typeof v.id === 'string' ? { id: v.id, votes: thumbsOf(v.votes), comment: typeof v.comment === 'string' ? clean(v.comment) : '', ...rest } : { id: null, votes: {}, comment: '', ...rest };
    } catch { return kept; }
  }
  const said = (v: PlaytestFeedback): boolean => Object.keys(v.votes).length > 0 || v.comment !== '';
  function keep(change: Partial<Kept>): void { kept = { ...now(), ...change }; try { d.kv.set(KEYS.playtest, JSON.stringify(kept)); } catch { blocked = true; } }
  /** The set an opinion is about now: that of the last match, else the active one, else that of the opinion this device has. Null while it is not known: such an opinion is not sent, so it never counts for version 1. */
  const target = (): number | null => now().playedOn ?? (kept.played > 0 ? null : kept.active?.no ?? (noSets ? 0 : said(kept) ? kept.votedOn : null));
  const last = (): PlaytestFeedback => { const { votes, comment, votedOn } = now(); return votedOn === target() ? { votes: { ...votes }, comment } : { votes: {}, comment: '' }; };
  const learn = (set: Active): void => { if (!known.some(k => k.no === set.no)) known.push(set); };
  const setOf = (moves: MovesRules): number | null => moves === 1 ? 0 : known.find(k => sameMoves(k.numbers, moves))?.no ?? (noSets && sameMoves(moves, MOVES_STANDARD) ? 0 : null);
  function played(moves: MovesRules, change: Partial<Kept> = {}): void {
    const no = setOf(moves);
    if (no === null) stale = true;
    keep({ ...change, playedOn: no, unnamed: no === null ? moves : null });
  }
  async function askServer(): Promise<void> {
    try {
      const state = await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + ROUTES.playtest.path, { method: 'GET', credentials: 'omit', cache: 'no-store', signal });
        if (res.status === 404) return { votes: false };   // a server from before the votes
        const answer: unknown = res.ok ? await res.json() : null;
        return isPlaytestState(answer) ? answer : null;
      }, ASK_MS);
      if (!state) return;
      open = state.votes; online = state.online === true; answeredAt = d.time(); stale = false; noSets = state.set === undefined;
      const active = activeOf(state.set);
      if (active) learn(active);
      // A set this version cannot play, or one the server cannot name now, changes nothing: the last known one stays.
      if (active || noSets) { if (JSON.stringify(now().active) !== JSON.stringify(active)) keep({ active }); d.useNumbers(active?.numbers ?? null); }
      const { unnamed } = now(); if (unnamed) played(unnamed);
    } catch { /* no answer: the next visit asks again */ }
  }
  const stored = now().active;
  if (stored) { learn(stored); d.useNumbers(stored.numbers); }
  return {
    refresh: () => open !== null && !stale && d.time() - answeredAt < FRESH_MS ? Promise.resolve() : asking ??= askServer().finally(() => { asking = null; }),
    playsOnline: () => online,
    holds: () => said(now()),
    offers: () => open && target() !== null ? 'vote' : open !== null && said(now()) ? 'delete' : null,
    finished(mode, moves) {
      played(moves, { mode, played: now().played + 1 });
      ask = kept.played % EVERY === 1;
    },
    last,
    due() { const due = ask && open === true && target() !== null && !said(last()); if (due) ask = false; return due; },
    async send(feedback) {
      if (d.offline()) throw new Error('playtest vote: no network');
      const votes = thumbsOf(feedback.votes), comment = clean(feedback.comment), before = now(), set = target();
      const id = before.id ?? d.newId(), empty = !said({ votes, comment });
      if (!empty && set === null) throw new Error('playtest vote: the set is not known');
      // The number is kept before the request goes out: when the answer is lost, the server may hold the opinion, and only this number changes or deletes it.
      if (!empty) keep({ id, votes, comment, votedOn: set ?? 0 });
      const record = (): string => { const { votes: v, comment: c, votedOn } = now(); return JSON.stringify([v, c, votedOn]); }, written = record();
      /** Changes the record only while it still says what this request left there: another tab may have sent something since. */
      const settle = (change: Partial<Kept>): void => { if (record() === written) keep(change); };
      const body: PlaytestVoteMessage = { id, device: kindOf(d.device()), mode: before.mode, votes, comment, ...(set ? { set } : {}) };
      await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + ROUTES.playtestVote.path, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
        if (res.ok) return;
        // A plain refusal stored nothing. Any other error may come after the row was written. The number stays: another tab may use it.
        if (res.status < 500 || res.status === 503) settle({ votes: before.votes, comment: before.comment, votedOn: before.votedOn });
        throw new Error(`playtest vote refused: ${res.status}`);
      }, SEND_MS);
      ask = false;
      if (empty) settle({ id: null, votes: {}, comment: '' });
    },
  };
}
