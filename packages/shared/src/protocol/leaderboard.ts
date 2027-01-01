import { BOARD_CONTINENTS, BOARD_NAME_MAX, isBoardCountry, isProfileLook, type ProfileLook } from './board';
import { bool, int, isObj, list, lit, obj, opt, str, tagged, type Check } from './check';
import { isPublicId } from './profile';
import { isRankedMode, type RankedMode } from './rating';

/** Rows `GET /leaderboard` lists at most (#1333). */
export const LEADERBOARD_TOP = 100;
/** The first rows of a board, which stand on the podium (#2882). */
export const LEADERBOARD_PODIUM = 3;

/** What a player wears on the board (#2936), on the podium and in a row (#3258): the look of the public profile without the ball, which the board does not draw. */
export type PodiumLook = Omit<ProfileLook, 'ball'>;
// The profile's own check with a ball filled in, so both follow one rule for the ids.
export const isPodiumLook: Check<PodiumLook> = (v): v is PodiumLook => isObj(v) && isProfileLook({ ...v, ball: 'ball:logo' });

/**
 * One public row of `GET /leaderboard` (#1333, wire contract on #1333 of 2026-11-22). No e-mail, account id or profile id; the
 * random public id (#2325) is the only id.
 * `rank` is 1-based competition ranking: equal ratings share a rank (1, 2, 2, 4).
 */
export interface LeaderboardRow {
  rank: number;
  /** Board entry name, 1..18 characters. */
  name: string;
  /** Board entry flag, one of `BOARD_COUNTRIES` (`XX` = no flag). */
  country: string;
  /** Integer Elo. */
  rating: number;
  /** Settled ranked games; a listed account has at least one. */
  games: number;
  /** `games < RATING_PROVISIONAL_GAMES` (D5). */
  provisional: boolean;
  /** True only on the caller's own row. */
  you: boolean;
  /** The account's public profile id (#2325): the name links to `#/p/<publicId>`. Optional so a row without it still renders. */
  publicId?: string;
  /**
   * What the player wears (#2936), on any row of a board's `top` and only when the public profile shows it to a stranger. Absent for
   * everyone else; a server from before #3258 sends it on the first `LEADERBOARD_PODIUM` rows only. Without it the plain wobble stands there.
   */
  look?: PodiumLook;
}

/**
 * The caller's own position. `listed` can rank beyond the top 100; the other states carry no rank. Every rated state says
 * whether the rating is provisional, as the server decides it (#1438): the client keeps no threshold of its own.
 * `inactive` (#1699): no ranked duel inside the activity window. It outranks `hidden` and `no-entry` and says whether
 * "hide me" is on. `guest` (#2322): the read without an account, which has no own position.
 */
export type LeaderboardMe =
  | { state: 'listed'; row: LeaderboardRow }
  | { state: 'hidden'; rating: number; games: number; provisional: boolean }
  | { state: 'no-entry'; rating: number; games: number; provisional: boolean }
  | { state: 'inactive'; rating: number; games: number; provisional: boolean; hidden: boolean }
  | { state: 'unrated' }
  | { state: 'guest' };

/**
 * A regional board (#1699): the caller's own continent or country, built by the global rules (active, not hidden, published)
 * from the accounts of that region only, with ranks inside the region. `region` is a `BOARD_CONTINENTS` id or a board country.
 */
export interface LeaderboardRegion {
  scope: 'continent' | 'country';
  region: string;
  top: LeaderboardRow[];
  me: LeaderboardMe;
}

export interface LeaderboardReply {
  /** The global board: at most `LEADERBOARD_TOP` rows, sorted by rank; ties by games desc, then by entry update time. */
  top: LeaderboardRow[];
  me: LeaderboardMe;
  /** Epoch ms of the snapshot both `top` and `me` were built from. */
  asOf: number;
  /** The activity window in days (#1699): only accounts with a ranked duel inside it are listed and ranked. */
  activeDays: number;
  /**
   * The regional boards the caller sees (#1699), continent before country: only its own regions, and only while a region has
   * more active listed accounts than its threshold. The server decides; the client counts nothing. Empty: Global only.
   */
  regional: LeaderboardRegion[];
  /**
   * The ranked mode of this board (`?mode=`, #2926) and the caller's own global position in each mode. Both are absent while the server
   * has Ranked Turbo switched off: the board is then the Classic one.
   */
  mode?: RankedMode;
  modes?: Record<RankedMode, LeaderboardMe>;
}

// The client puts `rank` and `rating` into innerHTML on the strength of this guard (#1334): every number is a finite integer.
export const isLeaderboardRow: Check<LeaderboardRow> = obj<LeaderboardRow>({
  rank: int(1), name: str(1, BOARD_NAME_MAX), country: isBoardCountry, rating: int(), games: int(1), provisional: bool, you: bool, publicId: opt(isPublicId), look: opt(isPodiumLook),
});
const standing = { rating: int(), games: int(1), provisional: bool };
export const isLeaderboardMe: Check<LeaderboardMe> = tagged<LeaderboardMe, 'state'>('state', {
  listed: obj<{ state: 'listed'; row: LeaderboardRow }>({ state: lit('listed'), row: isLeaderboardRow }),
  hidden: obj<Extract<LeaderboardMe, { state: 'hidden' }>>({ state: lit('hidden'), ...standing }),
  'no-entry': obj<Extract<LeaderboardMe, { state: 'no-entry' }>>({ state: lit('no-entry'), ...standing }),
  inactive: obj<Extract<LeaderboardMe, { state: 'inactive' }>>({ state: lit('inactive'), ...standing, hidden: bool }),
  unrated: obj<{ state: 'unrated' }>({ state: lit('unrated') }),
  guest: obj<{ state: 'guest' }>({ state: lit('guest') }),
});
const isRegion: Check<string> = (v): v is string => (BOARD_CONTINENTS as readonly unknown[]).includes(v) || (isBoardCountry(v) && v !== 'XX');
const isLeaderboardRegion: Check<LeaderboardRegion> = (v): v is LeaderboardRegion =>
  obj<LeaderboardRegion>({ scope: lit('continent', 'country'), region: isRegion, top: list(isLeaderboardRow, LEADERBOARD_TOP), me: isLeaderboardMe })(v)
  // A continent board names a continent, a country board a country.
  && (v.scope === 'continent') === (BOARD_CONTINENTS as readonly string[]).includes(v.region);
export const isLeaderboardReply: Check<LeaderboardReply> = obj<LeaderboardReply>({
  top: list(isLeaderboardRow, LEADERBOARD_TOP), me: isLeaderboardMe, asOf: int(0), activeDays: int(1), regional: list(isLeaderboardRegion, 2),
  mode: opt(isRankedMode), modes: opt(obj<Record<RankedMode, LeaderboardMe>>({ classic: isLeaderboardMe, turbo: isLeaderboardMe })),
});

/** `board` with every podium look that is none left out of its rows; whatever else is wrong stays for the check. */
const withoutBrokenLooks = (board: unknown): unknown => !isObj(board) || !Array.isArray(board.top) ? board : { ...board, top: board.top.map((r: unknown) => {
  if (!isObj(r) || r.look === undefined || isPodiumLook(r.look)) return r;
  const { look: _broken, ...row } = r;
  return row;
}) };
/** The reply as the client reads it (#2936): a broken look costs only itself, so its place shows the plain wobble; null when anything else is wrong. */
export function readLeaderboardReply(body: unknown): LeaderboardReply | null {
  const read = withoutBrokenLooks(body);
  const reply = isObj(read) && Array.isArray(read.regional) ? { ...read, regional: read.regional.map(withoutBrokenLooks) } : read;
  return isLeaderboardReply(reply) ? reply : null;
}
