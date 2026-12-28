import { eventForWeek, isEventPlaylist, MATCH_TICKET_TTL_MS, WEEKEND_BONUS_FACTOR } from '@wobble/shared/protocol';
import { DAYTIMES, type Daytime } from '../data/daytime';
import { careerOpponent } from '../data/career';
import type { SkinRef } from '../config/types';
import { SIM_VERSION } from '../sim/version';
import type { CareerConfirmation } from './account-economy';
import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';
import { validateReplayDoc, type ReplayDoc } from './replay-codec';

/**
 * The open match of a profile (#2407): a started local bot match (free, career or weekly event) that the player has not finished
 * or given up. The match itself is its start rules and its inputs so far, which is a replay document of the match as far as it went
 * (`replay`): seed, rules, the scene frame at the start, the looks and the input log. Everything else here is what a replay does
 * not hold. The state of the match is never stored: the sim is deterministic, so the seed and the inputs reach the exact state.
 */
export interface OpenMatchTicket {
  id: string;
  /** The account that took the ticket: only it may use the ticket (null: the ticket was taken without an account). */
  account: string | null;
  profiles: [string | null, string | null];
  /** The server's expiry of the ticket, as the ticket holder keeps it for its unsent log. */
  expiresAt: number;
  career?: CareerConfirmation;
}
export type OpenMatchVariant =
  | { kind: 'career'; opponent: string }
  | { kind: 'event'; weekId: string; catalogVersion: number; eventId: string; level: number }
  /** A match of a Bonus Run (#2976): the seed of the run, the match in it, and whether the Second Chance was used before it. */
  | { kind: 'run'; seed: number; step: number; again?: true };
/** The tab that plays the match, and when it last wrote it: another tab does not continue the same match while this is fresh. */
export interface OpenMatchClaim { tab: string; at: number }
export interface OpenMatch {
  profileId: string;
  /** Wall clock (ms since the epoch) at the match start; the limit counts from here. */
  startedAt: number;
  expiresAt: number;
  ticket: OpenMatchTicket | null;
  /** The match started without a ticket while one was wanted: it pays nothing, now as then. */
  unpaid: boolean;
  variant: OpenMatchVariant | null;
  daytime: Daytime;
  /** 1 or the weekend factor: the only values the game produces. */
  weekendFactor: number;
  /** Null: no tab plays it (a match that was only written, or by a build before the claim). */
  claim: OpenMatchClaim | null;
  /** Name and look of the bot on side 1. */
  bot: { name: string; skin: SkinRef } | null;
  replay: ReplayDoc;
}

/** The limit of a match without a ticket; a match with one lives as long as the ticket does (the server needs its log before then). */
export const OPEN_MATCH_LIFE_MS = MATCH_TICKET_TTL_MS;
/**
 * How long a tab's claim holds without a new write. The playing tab renews it at every write (point end, pause, hide); a tab that
 * crashed stops renewing, so its match is free again after this time. Long enough for a paused match to wait in an open tab.
 */
export const OPEN_MATCH_CLAIM_MS = 5 * 60_000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
const side = (v: unknown): v is string | null => v === null || text(v);

function ticketOf(v: unknown): OpenMatchTicket | null | undefined {
  if (v === null) return null;
  if (!isObj(v) || !text(v.id) || !(v.account === null || text(v.account)) || !Array.isArray(v.profiles) || v.profiles.length !== 2
    || !v.profiles.every(side) || !natural(v.expiresAt)) return undefined;
  const c = v.career;
  const career = isObj(c) && text(c.profileId) && text(c.opponentId) ? { career: { profileId: c.profileId, opponentId: c.opponentId } } : {};
  return { id: v.id, account: v.account, profiles: [v.profiles[0] as string | null, v.profiles[1] as string | null], expiresAt: v.expiresAt, ...career };
}
function claimOf(v: unknown): OpenMatchClaim | null {
  return isObj(v) && text(v.tab) && natural(v.at) ? { tab: v.tab, at: v.at } : null;
}
function variantOf(v: unknown): OpenMatchVariant | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  if (v.kind === 'career') return text(v.opponent) ? { kind: 'career', opponent: v.opponent } : undefined;
  if (v.kind === 'event' && natural(v.level) && v.level <= 2 && isEventPlaylist({ kind: 'event', weekId: v.weekId, catalogVersion: v.catalogVersion, eventId: v.eventId })) {
    return { kind: 'event', weekId: v.weekId as string, catalogVersion: v.catalogVersion as number, eventId: v.eventId as string, level: v.level };
  }
  if (v.kind === 'run') return natural(v.seed) && natural(v.step) ? { kind: 'run', seed: v.seed, step: v.step, ...(v.again === true && { again: true }) } : undefined;
  return undefined;
}

/**
 * One stored entry, or null when it is damaged. Only the shape is read here: whether the current game can rebuild the match
 * (`resumable`) is a second question, because that match still has to end as a give-up, not vanish.
 */
export function parseOpenMatch(v: unknown): OpenMatch | null {
  if (!isObj(v) || !text(v.profileId) || !natural(v.startedAt) || !natural(v.expiresAt) || typeof v.unpaid !== 'boolean') return null;
  const ticket = ticketOf(v.ticket), variant = variantOf(v.variant);
  if (ticket === undefined || variant === undefined) return null;
  if (!DAYTIMES.includes(v.daytime as Daytime) || typeof v.weekendFactor !== 'number' || !Number.isFinite(v.weekendFactor) || v.weekendFactor <= 0) return null;
  const weekendFactor = v.weekendFactor === WEEKEND_BONUS_FACTOR ? WEEKEND_BONUS_FACTOR : 1;
  const b = v.bot;
  if (b !== null && !(isObj(b) && typeof b.name === 'string' && isObj(b.skin) && text(b.skin.id) && Array.isArray(b.skin.parts) && b.skin.parts.every(p => typeof p === 'string'))) return null;
  if (!validateReplayDoc(v.replay) || v.replay.rules.mode !== 'bot') return null;
  if (v.replay.rules.run?.step !== (variant?.kind === 'run' ? variant.step : undefined)) return null;   // the rules of a run and its place in the run belong together
  // The career confirmation is kept only when it names this profile and this match's opponent: an edited one would lift another ladder.
  const c = ticket?.career, own = variant?.kind === 'career' && c?.profileId === v.profileId && c.opponentId === variant.opponent;
  if (ticket && c && !own) delete ticket.career;
  const bot = b === null ? null : { name: (b as { name: string }).name, skin: { id: (b as { skin: SkinRef }).skin.id, parts: [...(b as { skin: SkinRef }).skin.parts] } };
  return { profileId: v.profileId, startedAt: v.startedAt, expiresAt: v.expiresAt, ticket, unpaid: v.unpaid, variant, daytime: v.daytime as Daytime, weekendFactor, claim: claimOf(v.claim), bot, replay: v.replay };
}

/**
 * Whether this build plays the stored match as the build that started it did: a stored match of an older sim version plays
 * differently from here on, a variant that the catalogue no longer knows has other rules. Such a match cannot be continued.
 */
export function resumable(m: OpenMatch): boolean {
  if ((m.replay.rules.simVersion ?? 4) !== SIM_VERSION) return false;
  const v = m.variant;
  if (v?.kind === 'career') return careerOpponent(v.opponent) !== undefined;
  if (v?.kind === 'event') return eventForWeek(v.weekId) !== null;
  return true;
}

/** What the store holds: the entries that read, and how many records or documents did not (they are lost, the player is told). */
export interface OpenMatchRead { entries: OpenMatch[]; damaged: number }
/** Reads the stored document text. Never throws. */
function parseOpenMatches(raw: string | null): OpenMatchRead {
  if (raw === null) return { entries: [], damaged: 0 };
  try {
    const doc: unknown = JSON.parse(raw);
    if (!isObj(doc) || doc.version !== 1 || !Array.isArray(doc.entries)) return { entries: [], damaged: 1 };
    const seen = new Set<string>(), entries: OpenMatch[] = [];
    for (const e of doc.entries) { const m = parseOpenMatch(e); if (m && !seen.has(m.profileId)) { seen.add(m.profileId); entries.push(m); } }
    return { entries, damaged: doc.entries.length - entries.length };
  } catch { return { entries: [], damaged: 1 }; }
}
/** The stored text, or null when there is none or the store is blocked. */
function rawOf(kv: KeyValueStore): string | null {
  try { return kv.get(KEYS.openMatch); } catch { return null; }
}
/** Reads every stored entry. A damaged entry is skipped and counted; a damaged document counts as one. Never throws. */
export const inspectOpenMatches = (kv: KeyValueStore): OpenMatchRead => parseOpenMatches(rawOf(kv));
/** The entries that read; see `inspectOpenMatches`. */
export const readOpenMatches = (kv: KeyValueStore): OpenMatch[] => inspectOpenMatches(kv).entries;
/** The text of a document, or null for an empty list (which removes the key). */
const documentOf = (entries: readonly OpenMatch[]): string | null => entries.length === 0 ? null : JSON.stringify({ version: 1, entries });
/** False when the store refused the write (full or blocked). An empty list removes the key. */
export function writeOpenMatches(kv: KeyValueStore, entries: readonly OpenMatch[]): boolean {
  try {
    const raw = documentOf(entries);
    if (raw === null) kv.remove(KEYS.openMatch); else kv.set(KEYS.openMatch, raw);
    return true;
  } catch { return false; }
}

/** The open matches on this device, at most one per profile. Reads fresh each time: another tab may have written. */
export interface OpenMatchStore {
  get(profileId: string): OpenMatch | null;
  /** Replaces the profile's entry. False when the store refused the write: the match runs on, but cannot be continued. */
  put(m: OpenMatch): boolean;
  remove(profileId: string): void;
  /**
   * Takes the profile's match for a tab that continues it: null when there is none or when another tab holds it (it wrote within
   * `OPEN_MATCH_CLAIM_MS`). The claim is written before the match is rebuilt, so a second tab that asks next finds it taken.
   */
  claim(profileId: string, tab: string, now: number): OpenMatch | null;
}
/**
 * The store over `kv`. It remembers the document it last read or wrote, as text with its entries: while the stored text is that
 * very text, nothing is parsed or checked again (a long match's inputs are written at every point end, and the screens read the
 * record at every render). Another tab's write changes the text, which is read and checked once. Entries are never changed in place.
 */
export function createOpenMatchStore(kv: KeyValueStore): OpenMatchStore {
  let known: { raw: string; entries: OpenMatch[] } | null = null;
  const read = (): OpenMatch[] => {
    const raw = rawOf(kv);
    if (raw === null) { known = null; return []; }
    if (known?.raw === raw) return known.entries;
    const entries = parseOpenMatches(raw).entries;
    known = { raw, entries };
    return entries;
  };
  const write = (entries: readonly OpenMatch[]): boolean => {
    let raw: string | null;
    try { raw = documentOf(entries); if (raw === null) kv.remove(KEYS.openMatch); else kv.set(KEYS.openMatch, raw); } catch { return false; }
    known = raw === null ? null : { raw, entries: [...entries] };
    return true;
  };
  return {
    get: profileId => read().find(m => m.profileId === profileId) ?? null,
    put(m) { return write([...read().filter(x => x.profileId !== m.profileId), m]); },
    remove(profileId) {
      const all = read(), rest = all.filter(m => m.profileId !== profileId);
      if (rest.length !== all.length) write(rest);
    },
    claim(profileId, tab, now) {
      const all = read(), m = all.find(x => x.profileId === profileId);
      if (!m || (m.claim && m.claim.tab !== tab && now - m.claim.at < OPEN_MATCH_CLAIM_MS)) return null;
      const taken: OpenMatch = { ...m, claim: { tab, at: Math.trunc(now) } };
      // A refused write (full storage) leaves the match unclaimed, but the player still continues it.
      return write([...all.filter(x => x !== m), taken]) ? taken : m;
    },
  };
}
