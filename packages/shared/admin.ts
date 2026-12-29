import type { PlaytestDevice, PlaytestMatch, PlaytestSet, PlaytestThumbs, PlaytestVoteMove } from './src/protocol/playtest';
import type { MatchBotPersonality } from './src/protocol/match';
import type { VisitMode } from './src/protocol/visit';

/** One UTC day of recorded visit activity. */
export interface AdminVisitDay {
  day: string;
  visits: number;
  directVisits: number;
  matches: Record<VisitMode, number>;
  registrations: number;
}

/** One UTC day of new records. `devices` counts every new device, `guestDevices` only those without an account. */
export interface AdminGrowthDay {
  day: string;
  accounts: number;
  devices: number;
  guestDevices: number;
}

/**
 * Verified bot matches of one UTC day for one bot personality and level (#2159): `matches` finished and verified, `playerWins` of
 * them won by the signed-in player (side 0). The bot won the rest. Days, personalities and levels without a match are absent.
 */
export interface AdminBotDay {
  day: string;
  personality: MatchBotPersonality;
  level: number;
  matches: number;
  playerWins: number;
}

/** A win rate from fewer matches than this in a table cell or chart point is marked as a small sample. */
export const ADMIN_BOT_MIN_MATCHES = 10;

/** Server aggregates only. No account/device identifiers or private save contents. */
export interface AdminStats {
  asOf: string;
  accounts: { total: number; new7Days: number; new30Days: number; unknownCreatedAt: number };
  devices: { guests: number; new7Days: number; new30Days: number };
  storage: {
    databaseBytes: number | null;
    documents: number; tombstones: number; documentBytes: number;
    accountDocuments: number; accountDocumentBytes: number;
  };
  rooms?: {
    current: number;
    scope: 'instance';
    since: string | null;
    coverage: 'complete' | 'incomplete' | 'unavailable';
    days: Array<{ day: string; code: number | null; quick: number | null; coverage: 'complete' | 'incomplete' | 'uninstrumented' | 'unavailable' }>;
  };
  /** Optional for older servers. Recorded counts are lower bounds, not unique people or P2P sessions. */
  tracking?: { coverage: 'unavailable' } | {
    coverage: 'recorded';
    live: {
      windowSeconds: number;
      visitors: number;
      matches: Record<VisitMode, number> & { total: number };
    };
    periods: Array<{
      days: 7 | 30;
      from: string;
      to: string;
      visits: number;
      directVisits: number;
      referrers: Array<{ host: string; visits: number }>;
      matches: Record<VisitMode, number>;
      registrations: number;
    }>;
    /**
     * Optional for older servers. The last 30 UTC days, oldest first; the last day is still running. These are calendar
     * days, `periods` are rolling windows: a sum of rows leaves out the part of the window before its first day.
     * `since` is the first day with recorded data (null: none); earlier rows are zero because nothing was recorded.
     */
    daily?: { window: 'utc-days'; since: string | null; days: AdminVisitDay[] };
  };
  /** Optional for older servers. New records per UTC day, as `daily`; accounts of unknown creation date are in no day. */
  growth?: { window: 'utc-days'; days: AdminGrowthDay[] };
  /**
   * Optional for older servers and missing when the bot read failed (#2159). Verified `mode: 'bot'` tickets of live signed-in
   * accounts (free bot matches, events, career) over the same 30 UTC days as `growth`, counted on the day of verification.
   * Sparse: only day, personality and level groups with a match. `minMatches`: rates from fewer matches are marked as a small sample.
   */
  bots?: { window: 'utc-days'; minMatches: number; days: AdminBotDay[] };
}

/** Admin-only account activity. Separate from the aggregate-only AdminStats contract. */
export interface AdminAccounts {
  asOf: string;
  /** `deviceCount`: linked devices that are not revoked or pending deletion. Optional for older servers. */
  accounts: Array<{ accountId: string; lastOnlineAt: string | null; deviceCount?: number;
    /** Published leaderboard fields, present together; absent before first publication or on older servers. */
    name?: string; publicId?: string; hidden?: boolean;
  }>;
  nextCursor: string | null;
}

/** What players think of the playtest (#2982), for admins only. Never holds the number of a device. */
export interface AdminPlaytest {
  asOf: string;
  /** False: the server takes no votes now; the old ones stay readable. */
  votesOn: boolean;
  /** Devices that voted, and their thumbs per move, within the asked controls and matches. */
  players: number;
  moves: Record<PlaytestVoteMove, { up: number; down: number }>;
  /** Finished matches of signed-in players, whatever was asked: a ticket does not know the controls. */
  matches: Record<PlaytestMatch, number>;
  /** Newest first. Text of strangers. `set`: the numbers it is about; absent for version 1 of the moves. */
  comments: { set?: number; day: string; device: PlaytestDevice; mode: PlaytestMatch; votes: PlaytestThumbs; comment: string }[];
  nextCursor: string | null;
}

/** The numbers of the playtest moves (#3065), for admins only: the active set, who changed it, and what players think of each set. */
export interface AdminPlaytestNumbers {
  asOf: string;
  active: PlaytestSet;
  /** The newest changes, newest first. `accountId` is null once the account is deleted; `name` is its public name, if it has one. */
  log: { set: number; numbers: PlaytestSet['numbers']; at: string; accountId: string | null; name: string | null }[];
  /** Sets with a vote or a finished match, and the active one; newest first. `set` null: version 1 of the moves, from before the sets. */
  sets: { set: number | null; players: number; moves: AdminPlaytest['moves']; matches: AdminPlaytest['matches'] }[];
}
/** `from`: the active set the admin changed. The server refuses the change when another one is active by now. */
export interface AdminPlaytestNumbersWrite { numbers: PlaytestSet['numbers']; from: number }
