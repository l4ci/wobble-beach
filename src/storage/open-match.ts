import { eventForWeek, isEventPlaylist, MATCH_TICKET_TTL_MS } from '@wobble/shared/protocol';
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
  | { kind: 'event'; weekId: string; catalogVersion: number; eventId: string; level: number };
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
  weekendFactor: number;
  /** Name and look of the bot on side 1. */
  bot: { name: string; skin: SkinRef } | null;
  replay: ReplayDoc;
}

/** The player can continue for as long as the match ticket lives. */
export const OPEN_MATCH_LIFE_MS = MATCH_TICKET_TTL_MS;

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
function variantOf(v: unknown): OpenMatchVariant | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  if (v.kind === 'career') return text(v.opponent) ? { kind: 'career', opponent: v.opponent } : undefined;
  if (v.kind === 'event' && natural(v.level) && v.level <= 2 && isEventPlaylist({ kind: 'event', weekId: v.weekId, catalogVersion: v.catalogVersion, eventId: v.eventId })) {
    return { kind: 'event', weekId: v.weekId as string, catalogVersion: v.catalogVersion as number, eventId: v.eventId as string, level: v.level };
  }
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
  const b = v.bot;
  if (b !== null && !(isObj(b) && typeof b.name === 'string' && isObj(b.skin) && text(b.skin.id) && Array.isArray(b.skin.parts) && b.skin.parts.every(p => typeof p === 'string'))) return null;
  if (!validateReplayDoc(v.replay) || v.replay.rules.mode !== 'bot') return null;
  const bot = b === null ? null : { name: (b as { name: string }).name, skin: { id: (b as { skin: SkinRef }).skin.id, parts: [...(b as { skin: SkinRef }).skin.parts] } };
  return { profileId: v.profileId, startedAt: v.startedAt, expiresAt: v.expiresAt, ticket, unpaid: v.unpaid, variant, daytime: v.daytime as Daytime, weekendFactor: v.weekendFactor, bot, replay: v.replay };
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
/** Reads every stored entry. A damaged entry is skipped and counted; a damaged document counts as one. Never throws. */
export function inspectOpenMatches(kv: KeyValueStore): OpenMatchRead {
  let raw: string | null;
  try { raw = kv.get(KEYS.openMatch); } catch { return { entries: [], damaged: 0 }; }
  if (raw === null) return { entries: [], damaged: 0 };
  try {
    const doc: unknown = JSON.parse(raw);
    if (!isObj(doc) || doc.version !== 1 || !Array.isArray(doc.entries)) return { entries: [], damaged: 1 };
    const seen = new Set<string>(), entries: OpenMatch[] = [];
    for (const e of doc.entries) { const m = parseOpenMatch(e); if (m && !seen.has(m.profileId)) { seen.add(m.profileId); entries.push(m); } }
    return { entries, damaged: doc.entries.length - entries.length };
  } catch { return { entries: [], damaged: 1 }; }
}
/** The entries that read; see `inspectOpenMatches`. */
export const readOpenMatches = (kv: KeyValueStore): OpenMatch[] => inspectOpenMatches(kv).entries;
/** False when the store refused the write (full or blocked). An empty list removes the key. */
export function writeOpenMatches(kv: KeyValueStore, entries: readonly OpenMatch[]): boolean {
  try {
    if (entries.length === 0) kv.remove(KEYS.openMatch); else kv.set(KEYS.openMatch, JSON.stringify({ version: 1, entries }));
    return true;
  } catch { return false; }
}

/** The open matches on this device, at most one per profile. Reads fresh each time: another tab may have written. */
export interface OpenMatchStore {
  get(profileId: string): OpenMatch | null;
  /** Replaces the profile's entry. False when the store refused the write: the match runs on, but cannot be continued. */
  put(m: OpenMatch): boolean;
  remove(profileId: string): void;
}
export function createOpenMatchStore(kv: KeyValueStore): OpenMatchStore {
  return {
    get: profileId => readOpenMatches(kv).find(m => m.profileId === profileId) ?? null,
    put(m) { return writeOpenMatches(kv, [...readOpenMatches(kv).filter(x => x.profileId !== m.profileId), m]); },
    remove(profileId) {
      const all = readOpenMatches(kv), rest = all.filter(m => m.profileId !== profileId);
      if (rest.length !== all.length) writeOpenMatches(kv, rest);
    },
  };
}
