/**
 * The rules of one online attempt that differ between an ordinary match (a room, a quick match) and Ranked (#1330, #1437).
 * Chosen once when the attempt starts (`OnlineConnOps.apply(reset)` gives `UNRATED`, `api.ranked()` picks `RANKED`) and read at
 * the seams: the service (ticket, retry, failure, rematch, alternatives), the match (departure, reconnect window), the
 * screens (rated). A second queue mode is a new value here, not a new hunt for branches.
 */
export interface MatchPolicy {
  /**
   * Where the match ticket comes from. `issued`: the host asks the ticket route and the guest joins it; no ticket only
   * leaves the match unverified. `paired`: the server sends it on the socket at pairing; the match never runs without it.
   * `none`: nobody asks for one, so none stays open on the server and counts there as a gap in a streak.
   */
  readonly ticket: 'issued' | 'paired' | 'none';
  /** A failed pairing tries again (within `QUICK_TRIES`); false: the first failure ends the search. */
  readonly retry: boolean;
  /** `ranked`: whatever failed, the player sees one failure (`ranked`) and taps again; only an unreachable server keeps its own. */
  readonly failure: 'kept' | 'ranked';
  /** While waiting, the search offers a bot match and a share link. */
  readonly alternatives: boolean;
  /** The pair may play again on the same link. */
  readonly rematch: boolean;
  /**
   * A 0:0 departure counts once both seats verified `DEPARTURE_VERIFIED` (#1332). One field with the reconnect window: a
   * confirmed-scoreless link loss waits the full `RECONNECT_MS` where a departure can count, else the short `SCORELESS_ABANDON_MS`.
   */
  readonly scorelessDepartureCounts: boolean;
  /** The match changes a rating: the search shows its clock and the own rating, the end screen the rating step and Nochmal Ranked. */
  readonly rated: boolean;
  /** A match of a tournament between devices (#2892): one try to connect, and its end leads back to the bracket. */
  readonly bracket: boolean;
  /** False: the match counts for the bracket only, and settles no reward and no statistics. */
  readonly pays: boolean;
}

/** Rooms and quick match. */
export const UNRATED: MatchPolicy = Object.freeze({
  ticket: 'issued', retry: true, failure: 'kept', alternatives: true, rematch: true, scorelessDepartureCounts: false, rated: false, bracket: false, pays: true,
});

/** Ranked (#1330): the server's ticket, one pairing, no rematch, a counted 0:0 departure, a rating. */
export const RANKED: MatchPolicy = Object.freeze({
  ticket: 'paired', retry: false, failure: 'ranked', alternatives: false, rematch: false, scorelessDepartureCounts: true, rated: true, bracket: false, pays: true,
});

/** A tournament between devices (#2892): an ordinary match for both players, but the bracket decides who plays next. */
export const BRACKET: MatchPolicy = Object.freeze({ ...UNRATED, retry: false, alternatives: false, rematch: false, bracket: true });
/** The same with a guest in the pair: such matches pay nothing for now. */
export const BRACKET_UNPAID: MatchPolicy = Object.freeze({ ...BRACKET, ticket: 'none', pays: false });
/** A room for two against two (#3000): it pays nothing yet, and the server does not check it. */
export const TEAM_ROOM: MatchPolicy = Object.freeze({ ...UNRATED, ticket: 'none', pays: false });
