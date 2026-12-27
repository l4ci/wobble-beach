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
}
/** `id` exists only while the server holds, or may hold, an opinion of this device. */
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
  const kept = read();
  let ask = false;
  /** The server's word; null until it came. */
  let open: boolean | null = null, online = false, asking: Promise<void> | null = null;
  function read(): Kept {
    const none: Kept = { id: null, votes: {}, comment: '', played: 0, mode: 'bot' };
    try {
      const v = JSON.parse(d.kv.get(KEYS.playtest) ?? 'null') as Record<string, unknown> | null;
      if (typeof v !== 'object' || v === null) return none;
      const played = Number.isSafeInteger(v.played) && (v.played as number) > 0 ? v.played as number : 0, mode = v.mode === 'online' ? 'online' : 'bot';
      return typeof v.id === 'string' ? { id: v.id, votes: thumbsOf(v.votes), comment: typeof v.comment === 'string' ? clean(v.comment) : '', played, mode } : { ...none, played, mode };
    } catch { return none; }
  }
  function keep(): void { try { d.kv.set(KEYS.playtest, JSON.stringify(kept)); } catch { /* blocked site storage: this page still knows it */ } }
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
    offers: () => open ? 'vote' : open === false && kept.id !== null ? 'delete' : null,
    finished(mode) {
      kept.mode = mode; kept.played++; keep();
      ask = kept.id === null && kept.played % EVERY === 1;
    },
    last: () => ({ votes: { ...kept.votes }, comment: kept.comment }),
    due() { const now = ask && open === true; if (now) ask = false; return now; },
    async send(feedback) {
      const votes = thumbsOf(feedback.votes), comment = clean(feedback.comment), before = { id: kept.id, votes: kept.votes, comment: kept.comment };
      const id = kept.id ?? d.newId(), empty = Object.keys(votes).length === 0 && !comment;
      // The number is kept before the request goes out: when the answer is lost, the server may hold the opinion, and only this number changes or deletes it.
      if (!empty) { Object.assign(kept, { id, votes, comment }); keep(); }
      const body: PlaytestVoteMessage = { id, device: kindOf(d.device()), mode: kept.mode, votes, comment };
      await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + ROUTES.playtestVote.path, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
        if (res.ok) return;
        // A plain refusal stored nothing. Any other error may come after the row was written.
        if (res.status < 500 || res.status === 503) { Object.assign(kept, before); keep(); }
        throw new Error(`playtest vote refused: ${res.status}`);
      }, SEND_MS);
      ask = false;
      if (empty) { Object.assign(kept, { id: null, votes: {}, comment: '' }); keep(); }
    },
  };
}
