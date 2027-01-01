import type { MemoryAccountGuard } from './memory-account-guard';
import { BOARD_CONTINENT, LEADERBOARD_TOP, RATING_PROVISIONAL_GAMES, type BoardEntry, type LeaderboardMe, type LeaderboardRegion, type LeaderboardReply, type LeaderboardRow, type PodiumLook, type ProfileLook, type RankedMode } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { DEFAULT_LEADERBOARD_CONFIG, type LeaderboardConfig } from './config';
import type { Rating } from './rating';

/**
 * The ranked board (#1333; wire contract on #1333, 2026-11-22). An account is listed only with a rating (#1331), a published
 * board entry (#1342), `hidden` off and a ranked duel (rated or held) at most `activeDays` days old (#1699); nothing else counts
 * toward a rank. Ranks are competition-style on the rating alone (equal
 * ratings share a rank); rows of one rating are ordered by games desc, then by the entry's update time (oldest first), then by
 * account id so the order is total.
 *
 * The stores answer two reads (#1411): every listed account, shared by all callers and cached by `leaderboardReader` for at most
 * `LEADERBOARD_CACHE_MS`, and the caller's own state, read live under the session and device check on every call. The reply
 * places the caller by its live state into the cached list, so `me` never comes from another caller's read and an own hide,
 * publish or rename shows at once; everybody else's change shows within the window.
 *
 * Each ranked mode (#2926) has a board of its own, built from its own ratings and duels by these rules; `hidden` counts for both. A read
 * without a mode is Classic.
 */
export interface LeaderboardStore {
  /** Every listed account, in any order. No caller: it is the same for everyone. */
  listed(mode?: RankedMode): Promise<Listed[]>;
  /** The caller's own rating and entry as of now. Read under the session and device check; throws like every account read. */
  own(proof: AccountProof, device: string, mode?: RankedMode): Promise<Own>;
}

/**
 * A listed account as the ranking needs it. `at` is the entry's last write time; `id` never leaves the server. `publicId` is the
 * entry's random public id (#2325), the only id a row carries.
 */
export interface Listed { id: string; rating: number; games: number; at: number; name: string; country: string; lastRankedAt: number; publicId: string }
/**
 * The caller's own state: its rating, its hide-me flag, its last ranked duel (null without one) and its listing when it qualifies
 * (rating, published entry, not hidden), and its entry's country (null without one), hidden or not: it picks the regional boards
 * (#1699). Neither read applies the activity window: that needs the time of the ranking.
 */
export interface Own { rating: Rating | null; hidden: boolean; listed: Listed | null; lastRankedAt: number | null; country: string | null }

/**
 * How long one ranking serves every caller: a settled match shows within it, as does a hidden or deleted account (#1411). Plus the
 * open screen's reload (`LEADERBOARD_RELOAD_MS`) it stays at most 60 s (#1470); a test holds the sum.
 */
export const LEADERBOARD_CACHE_MS = 30_000;

/** The total order of the board. */
export const boardOrder = (a: Listed, b: Listed): number =>
  b.rating - a.rating || b.games - a.games || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether a ranked duel at `lastRankedAt` still counts at `asOf`: a duel exactly `activeDays` days old does. */
const isActive = (lastRankedAt: number, asOf: number, activeDays: number): boolean => asOf - lastRankedAt <= activeDays * 86_400_000;

const provisional = (games: number): boolean => games < RATING_PROVISIONAL_GAMES;
const wireRow = (l: Listed, rank: number, you: boolean): LeaderboardRow =>
  ({ rank, name: l.name, country: l.country, rating: l.rating, games: l.games, provisional: provisional(l.games), you, publicId: l.publicId });

/** A board from `ranked` (sorted by `boardOrder`, the caller left out) with the caller's live listing put in its place. */
function placed(ranked: readonly Listed[], callerId: string, listed: Listed | null): { top: LeaderboardRow[]; mine: LeaderboardRow | null } {
  const board = [...ranked];
  if (listed) {
    const at = board.findIndex(l => boardOrder(listed, l) < 0);
    board.splice(at < 0 ? board.length : at, 0, listed);
  }
  const top: LeaderboardRow[] = [];
  let mine: LeaderboardRow | null = null, rank = 0;
  for (const [i, l] of board.entries()) {
    if (i === 0 || board[i - 1]!.rating !== l.rating) rank = i + 1;
    const you = l.id === callerId;
    if (i < LEADERBOARD_TOP || you) {
      const row = wireRow(l, rank, you);
      if (i < LEADERBOARD_TOP) top.push(row);
      if (you) mine = row;
    }
    if (i >= LEADERBOARD_TOP && (mine || !listed)) break;
  }
  return { top, mine };
}

/**
 * The reply for `callerId` from the ranked list (sorted by `boardOrder`) with the caller's own live listing put in its place.
 * Regional boards (#1699): the caller's own continent and country (from its entry, hidden or inactive too), each only while the
 * region has more active listed accounts than its threshold, the caller's live listing included. `XX` has neither.
 */
export function boardReply(ranked: readonly Listed[], callerId: string, own: Own, asOf: number, config: LeaderboardConfig): LeaderboardReply {
  const others = ranked.filter(l => l.id !== callerId);
  const inactive = own.lastRankedAt !== null && !isActive(own.lastRankedAt, asOf, config.activeDays);
  const listed = inactive ? null : own.listed;
  const standing = own.rating && { rating: own.rating.rating, games: own.rating.games, provisional: provisional(own.rating.games) };
  const meOf = (mine: LeaderboardRow | null): LeaderboardMe => mine ? { state: 'listed', row: mine }
    : !standing ? { state: 'unrated' }
    // Inactive wins over hidden and no entry (#1699): it is why the account would not be listed even after fixing those.
    : inactive ? { state: 'inactive', ...standing, hidden: own.hidden }
    // "Hide me" wins over a missing entry: it is the player's own choice, and the hidden state is what the screen offers to undo.
    : own.hidden ? { state: 'hidden', ...standing }
    // Rated, not hidden and not listed: no published entry.
    : { state: 'no-entry', ...standing };
  const global = placed(others, callerId, listed);
  const country = own.country !== null && own.country !== 'XX' ? own.country : null;
  const continent = country === null ? null : BOARD_CONTINENT[country] ?? null;
  const scopes = [
    { scope: 'continent' as const, region: continent, threshold: config.continentThreshold, of: (l: Listed) => BOARD_CONTINENT[l.country] === continent },
    { scope: 'country' as const, region: country, threshold: config.countryThreshold, of: (l: Listed) => l.country === country },
  ];
  const regional: LeaderboardRegion[] = [];
  for (const { scope, region, threshold, of } of scopes) {
    if (region === null) continue;
    const members = others.filter(of), mineHere = listed && of(listed) ? listed : null;
    if (members.length + (mineHere ? 1 : 0) <= threshold) continue;
    const board = placed(members, callerId, mineHere);
    regional.push({ scope, region, top: board.top, me: meOf(board.mine) });
  }
  return { top: global.top, me: meOf(global.mine), asOf, activeDays: config.activeDays, regional };
}

/**
 * The reply without an account (#2322): the public rows of every board, built by the same rules as for a caller who is not listed,
 * so a hidden, unpublished or inactive account stays out. No own position (`guest`) and no row is `you`. The regional boards are
 * those of `country` (the guest's local profile), each only above its threshold; null or `XX` gives Global only.
 */
export function guestReply(ranked: readonly Listed[], country: string | null, asOf: number, config: LeaderboardConfig): LeaderboardReply {
  const own: Own = { rating: null, hidden: false, listed: null, lastRankedAt: null, country };
  // No account id is empty, so no row is the caller's.
  const reply = boardReply(ranked, '', own, asOf, config), guest = { state: 'guest' } as const;
  return { ...reply, me: guest, regional: reply.regional.map(b => ({ ...b, me: guest })) };
}

/** The looks a stranger may see, by public id (#2936): `PublicProfileStore.strangerLooks`. */
export interface LookSource { strangerLooks(publicIds: readonly string[]): Promise<ReadonlyMap<string, ProfileLook>> }

/** How long a board waits for the looks of its rows: they are decoration, so past it the rows go out without them (#2936). */
export const PODIUM_LOOKS_WAIT_MS = 500;
/** One read of looks. `ready` never rejects: it ends with the read or after `PODIUM_LOOKS_WAIT_MS`; `found` is empty until the read succeeds. */
interface LookRead { found: ReadonlyMap<string, ProfileLook>; ok: boolean; ready: Promise<void> }
type Looks = Map<string, LookRead>;

/** Starts a read of `ids`. A failure or a timeout is logged once, by its kind only; `failed` runs when the read itself fails. */
function readLooks(source: LookSource, ids: readonly string[], failed: () => void): LookRead {
  let told = false;
  const tell = (why: string): void => { if (!told) console.error(JSON.stringify({ event: 'podium-looks-failed', why })); told = true; };
  const read: LookRead = { found: new Map(), ok: false, ready: Promise.resolve() };
  read.ready = new Promise(resolve => {
    const limit = setTimeout(() => { tell('timeout'); resolve(); }, PODIUM_LOOKS_WAIT_MS);
    source.strangerLooks(ids)
      .then(found => { read.found = found; read.ok = true; }, (e: unknown) => { failed(); tell(e instanceof Error ? e.name : typeof e); })
      .finally(() => { clearTimeout(limit); resolve(); });
  });
  return read;
}

/**
 * The boards as the routes serve them. One ranking per mode (`store.listed()`, sorted) serves every caller for `ttlMs` from the time it was
 * taken; concurrent reads share one ranking in flight, and a failed ranking is not kept. Time is the caller's `proof.now()`, the
 * clock every account read already uses. `ttlMs` 0 ranks on every read. `asOf` is the time the ranking was taken, and activity is
 * measured at it (#1699).
 */
export function leaderboardReader(store: LeaderboardStore, ttlMs = LEADERBOARD_CACHE_MS, config: LeaderboardConfig = DEFAULT_LEADERBOARD_CONFIG, source: LookSource | null = null) {
  /**
   * `guests`: the guest reply per country of this ranking, so a guest read costs a map lookup inside the window (#2322).
   * `looks`: the reads `dress` made for this ranking, by public id; they go with the ranking.
   */
  const kept: Partial<Record<RankedMode, { at: number; ranked: Promise<Listed[]>; guests: Map<string, Promise<LeaderboardReply>>; looks: Looks }>> = {};
  /** The dressed answer per reply object. A guest's reply is kept with its ranking, so its dressed answer is too and ends with it. */
  const dressedReplies = new WeakMap<LeaderboardReply, LeaderboardReply>();
  const ranking = (now: number, mode: RankedMode) => {
    const cached = kept[mode];
    if (cached && now >= cached.at && now - cached.at < ttlMs) return cached;
    const entry = { at: now, ranked: store.listed(mode).then(all => all.filter(l => isActive(l.lastRankedAt, now, config.activeDays)).sort(boardOrder)), guests: new Map<string, Promise<LeaderboardReply>>(), looks: new Map() as Looks };
    entry.ranked.catch(() => { if (kept[mode] === entry) delete kept[mode]; });
    return (kept[mode] = entry);
  };
  return {
    async read(proof: AccountProof, device: string, mode: RankedMode = 'classic'): Promise<LeaderboardReply> {
      // The caller's own read comes first: it is the session and device check, so a refused caller never starts a ranking.
      const own = await store.own(proof, device, mode);
      const { at, ranked } = ranking(proof.now(), mode);
      return boardReply(await ranked, proof.accountId, own, at, config);
    },
    /**
     * The global rank of `accountId` in `mode`'s ranking of `now` (#2325): competition style, as on the board; null when the account is
     * not listed there. Shares the board's cache, so a profile read costs no scan inside the window.
     */
    async rankOf(now: number, accountId: string, mode: RankedMode = 'classic'): Promise<number | null> {
      const ranked = await ranking(now, mode).ranked;
      const i = ranked.findIndex(l => l.id === accountId);
      if (i < 0) return null;
      let first = i;
      while (first > 0 && ranked[first - 1]!.rating === ranked[i]!.rating) first--;
      return first + 1;
    },
    /** The read without an account at `now`. `country` must be a board country or null: the route checks it, which bounds the cache. */
    readGuest(now: number, country: string | null, mode: RankedMode = 'classic'): Promise<LeaderboardReply> {
      const entry = ranking(now, mode), key = country ?? '';
      let reply = entry.guests.get(key);
      if (!reply) entry.guests.set(key, reply = entry.ranked.then(ranked => guestReply(ranked, country, entry.at, config)));
      return reply;
    },
    /**
     * `reply`, read from `mode`'s board, with the looks of its listed rows (#2936, #3258), global and regional: one read for all of them, at
     * most `LEADERBOARD_TOP` rows on each of three boards, and only for players this ranking has not asked for yet. A look lives as long as the ranking, so a changed outfit or a closed profile shows
     * no longer than its row does. A failed read leaves the looks out and is not kept. One that hangs holds the board for its limit
     * once; it stays the read of this ranking, so callers do not pile up queries, and its looks count when it ends.
     * The answer for guests is kept.
     */
    async dress(reply: LeaderboardReply, mode: RankedMode = 'classic'): Promise<LeaderboardReply> {
      if (!source) return reply;
      const before = dressedReplies.get(reply);
      if (before) return before;
      const looks: Looks = kept[mode]?.at === reply.asOf ? kept[mode].looks : new Map();
      const ids = [...new Set([reply, ...reply.regional].flatMap(b => b.top).flatMap(r => r.publicId ?? []))];
      const missing = ids.filter(id => !looks.has(id));
      if (missing.length) {
        const read = readLooks(source, missing, () => { for (const id of missing) if (looks.get(id) === read) looks.delete(id); });
        for (const id of missing) looks.set(id, read);
      }
      const found = new Map<string, PodiumLook>();
      const reads = ids.map(id => looks.get(id)!);
      await Promise.all(ids.map(async (id, i) => {
        const read = reads[i]!;
        await read.ready;
        const look = read.found.get(id);
        if (look) found.set(id, { skin: look.skin, parts: look.parts, color: look.color });
      }));
      const dressed = (top: LeaderboardRow[]): LeaderboardRow[] => top.map(r => {
        const look = r.publicId !== undefined ? found.get(r.publicId) : undefined;
        return look ? { ...r, look } : r;
      });
      const answer = { ...reply, top: dressed(reply.top), regional: reply.regional.map(b => ({ ...b, top: dressed(b.top) })) };
      // Only a complete answer is kept: after a failed or a late read the next caller looks again.
      if (reads.every(r => r.ok)) dressedReplies.set(reply, answer);
      return answer;
    },
  };
}

/** The board as `leaderboardReader` serves it; the public profile route reads its ranks. */
export type LeaderboardReader = ReturnType<typeof leaderboardReader>;

/** What the memory board reads from its sibling memory stores. */
export interface MemoryBoardSource {
  ratings(mode: RankedMode): Iterable<[accountId: string, rating: Rating, lastRankedAt: number]>;
  /** Every stored entry with its last write time and public id. */
  entries(): Iterable<[accountId: string, entry: BoardEntry, updatedAt: number, publicId: string]>;
  /** An account whose deletion is pending: never listed. */
  fenced(accountId: string): boolean;
}

type Rated = Rating & { lastRankedAt: number };

/** In-memory twin of `pgLeaderboardStore`; `guard` runs the account-save store's session, device and fence checks before the operation. */
export function memoryLeaderboardStore(guard: MemoryAccountGuard, source: MemoryBoardSource): LeaderboardStore {
  const listing = (id: string, rating: Rated | undefined, entry: { entry: BoardEntry; at: number; publicId: string } | undefined): Listed | null =>
    rating && entry && entry.entry.name !== null && entry.entry.country !== null && !entry.entry.hidden && !source.fenced(id)
      ? { id, rating: rating.rating, games: rating.games, at: entry.at, name: entry.entry.name, country: entry.entry.country, lastRankedAt: rating.lastRankedAt, publicId: entry.publicId } : null;
  const entries = () => new Map([...source.entries()].map(([id, entry, at, publicId]) => [id, { entry, at, publicId }]));
  const rated = (mode: RankedMode): Map<string, Rated> => new Map([...source.ratings(mode)].map(([id, r, lastRankedAt]) => [id, { ...r, lastRankedAt }]));
  return {
    async listed(mode = 'classic') {
      const byId = entries();
      return [...rated(mode)].flatMap(([id, r]) => listing(id, r, byId.get(id)) ?? []);
    },
    async own(proof, device, mode = 'classic') {
      return guard(proof, device, () => {
        const id = proof.accountId, r = rated(mode).get(id), entry = entries().get(id);
        return { rating: r ? { rating: r.rating, games: r.games } : null, hidden: entry?.entry.hidden ?? false, listed: listing(id, r, entry), lastRankedAt: r?.lastRankedAt ?? null, country: entry?.entry.country ?? null };
      });
    },
  };
}
