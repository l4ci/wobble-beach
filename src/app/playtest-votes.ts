import type { InputDevice } from '../config/types';
import { KEYS } from '../storage/keys';
import type { PlaytestFeedback, PlaytestPorts } from '../ui/contracts/playtest';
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
export interface PlaytestVotes {
  /** Whether the server takes votes now; an old server, a switched-off one and no connection all mean no. */
  open(): Promise<boolean>;
  /** A playtest match ended and the player left it. */
  finished(mode: PlaytestMatch): void;
  feedback: NonNullable<PlaytestPorts['feedback']>;
}
/** `id` exists only while the server holds an opinion of this device. */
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
export function createPlaytestVotes(d: PlaytestVotesDeps): PlaytestVotes {
  const kept = read();
  let ask = false;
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
  return {
    async open() {
      try {
        return await requestDeadline(async signal => {
          const res = await d.fetch(d.origin + ROUTES.playtest.path, { method: 'GET', credentials: 'omit', cache: 'no-store', signal });
          const state: unknown = res.ok ? await res.json() : null;
          return isPlaytestState(state) && state.votes;
        }, ASK_MS);
      } catch { return false; }
    },
    finished(mode) {
      kept.mode = mode; kept.played++; keep();
      ask = kept.id === null && kept.played % EVERY === 1;
    },
    feedback: {
      last: () => ({ votes: { ...kept.votes }, comment: kept.comment }),
      due() { const now = ask; ask = false; return now; },
      async send(feedback) {
        const votes = thumbsOf(feedback.votes), comment = clean(feedback.comment), id = kept.id ?? d.newId();
        const body: PlaytestVoteMessage = { id, device: kindOf(d.device()), mode: kept.mode, votes, comment };
        await requestDeadline(async signal => {
          const res = await d.fetch(d.origin + ROUTES.playtestVote.path, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
          if (!res.ok) throw new Error(`playtest vote refused: ${res.status}`);
        }, SEND_MS);
        ask = false;
        Object.assign(kept, { id: Object.keys(votes).length > 0 || comment ? id : null, votes, comment });
        keep();
      },
    },
  };
}
