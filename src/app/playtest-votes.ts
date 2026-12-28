import type { InputDevice } from '../config/types';
import { KEYS } from '../storage/keys';
import type { PlaytestFeedback, PlaytestFeedbackPort } from '../ui/contracts/playtest';
import { isPlaytestState, PLAYTEST_COMMENT_MAX, PLAYTEST_VOTE_MOVES, ROUTES, type PlaytestDevice, type PlaytestMatch, type PlaytestThumbs, type PlaytestVoteMessage } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

/** The card waits this long at most for the server's word on the votes. */
const ASK_MS = 2000, SEND_MS = 10_000;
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
}
/** `id`: the number this device votes under, from its first try until its opinion is deleted. */
interface Kept extends PlaytestFeedback { id: string | null; played: number; mode: PlaytestMatch }

const kindOf = (d: InputDevice): PlaytestDevice => d === 'touch' || d === 'tilt' ? 'touch' : d === 'gamepad' ? 'gamepad' : 'keyboard';
const thumbsOf = (v: unknown): PlaytestThumbs => {
  const of = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, out: PlaytestThumbs = {};
  for (const move of PLAYTEST_VOTE_MOVES) { const thumb = of[move]; if (thumb === 'up' || thumb === 'down') out[move] = thumb; }
  return out;
};
/** Line breaks stay; every other control character becomes a space, which is all the server accepts. */
// eslint-disable-next-line no-control-regex
const clean = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, PLAYTEST_COMMENT_MAX);

/** The player's opinion on the moves (#2982): when to ask, what this device said last, and the way to the server. Loads with the playtest card. */
export function createPlaytestVotes(d: PlaytestVotesDeps): PlaytestFeedbackPort {
  let kept: Kept = { id: null, votes: {}, comment: '', played: 0, mode: 'bot' };
  let ask = false, blocked = false;
  /** The server's word; null until it came. */
  let open: boolean | null = null, online = false, asking: Promise<void> | null = null;
  /** Other tabs write the same record, so every use starts from what is stored now; a page that cannot store keeps to its own copy. */
  function now(): Kept {
    if (blocked) return kept;
    try {
      const v = JSON.parse(d.kv.get(KEYS.playtest) ?? 'null') as Record<string, unknown> | null;
      if (typeof v !== 'object' || v === null) return kept;
      const played = Number.isSafeInteger(v.played) && (v.played as number) > 0 ? v.played as number : 0, mode = v.mode === 'online' ? 'online' : 'bot';
      return kept = typeof v.id === 'string' ? { id: v.id, votes: thumbsOf(v.votes), comment: typeof v.comment === 'string' ? clean(v.comment) : '', played, mode } : { id: null, votes: {}, comment: '', played, mode };
    } catch { return kept; }
  }
  const said = (v: PlaytestFeedback): boolean => Object.keys(v.votes).length > 0 || v.comment !== '';
  function keep(change: Partial<Kept>): void { kept = { ...now(), ...change }; try { d.kv.set(KEYS.playtest, JSON.stringify(kept)); } catch { blocked = true; } }
  const last = (): PlaytestFeedback => { const { votes, comment } = now(); return { votes: { ...votes }, comment }; };
  async function askServer(): Promise<void> {
    try {
      open = await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + ROUTES.playtest.path, { method: 'GET', credentials: 'omit', cache: 'no-store', signal });
        if (res.status === 404) return false;   // a server from before the votes
        const state: unknown = res.ok ? await res.json() : null;
        if (!isPlaytestState(state)) return null;
        online = state.online === true;
        return state.votes;
      }, ASK_MS);
    } catch { /* no answer: the next visit asks again */ }
  }
  return {
    refresh: () => open !== null ? Promise.resolve() : asking ??= askServer().finally(() => { asking = null; }),
    playsOnline: () => online,
    offers: () => open ? 'vote' : open === false && said(now()) ? 'delete' : null,
    finished(mode) {
      keep({ mode, played: now().played + 1 });
      ask = kept.played % EVERY === 1;
    },
    last,
    due() { const due = ask && open === true && !said(now()); if (due) ask = false; return due; },
    async send(feedback) {
      if (d.offline()) throw new Error('playtest vote: no network');
      const votes = thumbsOf(feedback.votes), comment = clean(feedback.comment), before = now();
      const id = before.id ?? d.newId(), empty = !said({ votes, comment });
      // The number is kept before the request goes out: when the answer is lost, the server may hold the opinion, and only this number changes or deletes it.
      if (!empty) keep({ id, votes, comment });
      const written = JSON.stringify(last());
      /** Changes the record only while it still says what this request left there: another tab may have sent something since. */
      const settle = (change: Partial<Kept>): void => { if (JSON.stringify(last()) === written) keep(change); };
      const body: PlaytestVoteMessage = { id, device: kindOf(d.device()), mode: before.mode, votes, comment };
      await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + ROUTES.playtestVote.path, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
        if (res.ok) return;
        // A plain refusal stored nothing. Any other error may come after the row was written. The number stays: another tab may use it.
        if (res.status < 500 || res.status === 503) settle({ votes: before.votes, comment: before.comment });
        throw new Error(`playtest vote refused: ${res.status}`);
      }, SEND_MS);
      ask = false;
      if (empty) settle({ id: null, votes: {}, comment: '' });
    },
  };
}
