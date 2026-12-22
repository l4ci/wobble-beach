import type { MatchSubmission } from '@wobble/shared/protocol';
import type { KeyValueStore } from './kv-repository';
import type { QuestState } from '../config/quests';
import { KEYS } from './keys';
import { parseQuestState } from './quest-codec';

/**
 * `quests` (#1549): the server's quest state of the profile, the progress that pays; null when the server has drawn none yet or
 * sent one this codec cannot read. Absent when the server sent no key (an older server): the client then shows its own.
 */
export interface EconomyEntry { gold: number; xp: number; owned: string[]; revision: number; quests?: QuestState | null }
/**
 * `offAt` (#2531): per account, when an answer left it with no live profile (`live: false`, a 404 without the route, an
 * `unknown-profile` 404), in ms since the epoch. Absent in caches written before #2531.
 */
export interface EconomyCache { version: 1; accounts: Record<string, Record<string, EconomyEntry>>; offAt?: Record<string, number> }
export interface ResultParticipant { profileId: string; estimate: { gold: number; xp: number } }
export interface CareerConfirmation { profileId: string; opponentId: string }
/** `keepUntil`: a bot give-up, which the server books after the ticket's expiry too (#2683), waits until then; any other result ends at `expiresAt`. `unread`: the server answered a send with a success nobody could read (#2788), so it may have booked the result. */
export interface QueuedResult {
  accountId: string; ticketId: string; submission: MatchSubmission; expiresAt: number;
  participants: ResultParticipant[]; state: 'queued' | 'pending'; career?: CareerConfirmation; keepUntil?: number; unread?: true;
}
export interface ResultQueue { version: 1; entries: QueuedResult[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isNonNegInt = (v: unknown): v is number => isInt(v) && v >= 0;

function load(kv: KeyValueStore, key: string): Record<string, unknown> | null {
  try {
    const raw = kv.get(key);
    if (raw === null) return null;
    const v: unknown = JSON.parse(raw);
    return isObj(v) && v.version === 1 ? v : null;
  } catch {
    return null;
  }
}
/** False when the store refused the write (full or blocked); the caller decides what that means. */
function save(kv: KeyValueStore, key: string, value: unknown): boolean {
  try { kv.set(key, JSON.stringify(value)); return true; } catch { return false; }
}

const isEntry = (v: unknown): v is EconomyEntry =>
  isObj(v) && isInt(v.gold) && isNonNegInt(v.xp) && isNonNegInt(v.revision) && Array.isArray(v.owned) && v.owned.every(i => typeof i === 'string');

/** The cached live view per account and profile. Invalid or missing data reads as an empty cache; never throws. */
export function readEconomyCache(kv: KeyValueStore): EconomyCache {
  const root = load(kv, KEYS.economy), out: EconomyCache = { version: 1, accounts: {} };
  if (!root || !isObj(root.accounts)) return out;
  for (const [accountId, profiles] of Object.entries(root.accounts)) {
    if (!isObj(profiles)) continue;
    const kept: Record<string, EconomyEntry> = {};
    for (const [profileId, e] of Object.entries(profiles)) {
      if (isEntry(e)) kept[profileId] = { gold: e.gold, xp: e.xp, owned: [...e.owned], revision: e.revision, ...(e.quests === undefined ? {} : { quests: parseQuestState(e.quests) }) };
    }
    out.accounts[accountId] = kept;
  }
  if (isObj(root.offAt)) {
    const offAt = Object.fromEntries(Object.entries(root.offAt).filter(([id, at]) => id in out.accounts && isNonNegInt(at))) as Record<string, number>;
    if (Object.keys(offAt).length > 0) out.offAt = offAt;
  }
  return out;
}
/** The cache is a convenience: a refused write leaves the old one, and the next read of the route tries again. */
export function writeEconomyCache(kv: KeyValueStore, cache: EconomyCache): void { save(kv, KEYS.economy, cache); }

const isSubmission = (v: unknown): v is MatchSubmission => isObj(v) && isInt(v.length) && v.length >= 1 && typeof v.body === 'string' && isNonNegInt(v.checksum) && v.checksum <= 2 ** 32 - 1
  && (v.giveUp === undefined || (isObj(v.giveUp) && (v.giveUp.seat === null || v.giveUp.seat === 0 || v.giveUp.seat === 1)));
const isParticipant = (v: unknown): v is ResultParticipant =>
  isObj(v) && typeof v.profileId === 'string' && v.profileId !== '' && isObj(v.estimate) && isInt(v.estimate.gold) && isInt(v.estimate.xp);

/** Old version-1 entries held one profile; normalize them to the ticket's participant list on read. */
function queued(v: unknown): QueuedResult | null {
  if (!isObj(v) || typeof v.accountId !== 'string' || v.accountId === '' || typeof v.ticketId !== 'string' || v.ticketId === ''
    || !isSubmission(v.submission) || !isInt(v.expiresAt) || (v.state !== 'queued' && v.state !== 'pending')) return null;
  const participants = v.participants === undefined && isParticipant(v) ? [v] : v.participants;
  if (!Array.isArray(participants) || !participants.length || !participants.every(isParticipant)
    || new Set(participants.map(p => p.profileId)).size !== participants.length) return null;
  return {
    accountId: v.accountId, ticketId: v.ticketId, submission: { length: v.submission.length, body: v.submission.body, checksum: v.submission.checksum, ...(v.submission.giveUp ? { giveUp: { seat: v.submission.giveUp.seat } } : {}) },
    ...(isObj(v.career) && typeof v.career.profileId === 'string' && typeof v.career.opponentId === 'string'
      && v.career.opponentId !== '' && participants.some(p => isObj(v.career) && p.profileId === v.career.profileId) ? { career: { profileId: v.career.profileId, opponentId: v.career.opponentId } } : {}),
    ...(isInt(v.keepUntil) ? { keepUntil: v.keepUntil } : {}), ...(v.unread === true ? { unread: true } : {}),
    expiresAt: v.expiresAt, participants: participants.map(p => ({ profileId: p.profileId, estimate: { gold: p.estimate.gold, xp: p.estimate.xp } })), state: v.state,
  };
}

/** The results waiting for the server. Invalid entries are dropped; invalid or missing data reads as an empty queue. */
export function readResultQueue(kv: KeyValueStore): ResultQueue {
  const root = load(kv, KEYS.results);
  if (!root || !Array.isArray(root.entries)) return { version: 1, entries: [] };
  return { version: 1, entries: root.entries.flatMap(v => { const e = queued(v); return e ? [e] : []; }) };
}
function resultQueueDocument(entries: QueuedResult[]) {
  // Keep the old reader able to retry the log after a rollback; current readers use the full participant list.
  return { version: 1 as const, entries: entries.map(e => ({ ...e, ...e.participants[0] })) };
}
/** The actual stored character count, including the first participant's rollback compatibility fields. */
export function resultQueueSize(entries: QueuedResult[]): number { return JSON.stringify(resultQueueDocument(entries)).length; }
/** False when the store refused the write: the queue reports a new result it could not keep. */
export function writeResultQueue(kv: KeyValueStore, q: ResultQueue): boolean { return save(kv, KEYS.results, resultQueueDocument(q.entries)); }

/**
 * A shop or claim command whose request id was stored before it was sent. `target`: the item id, the set id of a set
 * purchase, `${id}:${tier}` of an achievement claim, or the quest id. A retry of the same command reuses the id, so the server books it once.
 */
export interface PendingCommand { accountId: string; kind: 'shop' | 'set' | 'achievement' | 'quest'; profileId: string; target: string; requestId: string }
export interface CommandDoc { version: 1; entries: PendingCommand[] }
const isPending = (v: unknown): v is PendingCommand =>
  isObj(v) && typeof v.accountId === 'string' && v.accountId !== '' && (v.kind === 'shop' || v.kind === 'set' || v.kind === 'achievement' || v.kind === 'quest')
  && typeof v.profileId === 'string' && v.profileId !== '' && typeof v.target === 'string' && v.target !== '' && typeof v.requestId === 'string' && v.requestId !== '';

/** The stored commands. Entries that fail validation are dropped; invalid or missing data reads as empty. */
export function readEconomyCommands(kv: KeyValueStore): CommandDoc {
  const root = load(kv, KEYS.economyCommands);
  if (!root || !Array.isArray(root.entries)) return { version: 1, entries: [] };
  return { version: 1, entries: root.entries.filter(isPending).map(e => ({ accountId: e.accountId, kind: e.kind, profileId: e.profileId, target: e.target, requestId: e.requestId })) };
}
/** False when the store refused the write: the command must not be sent, a lost request id could book twice. */
export function writeEconomyCommands(kv: KeyValueStore, doc: CommandDoc): boolean { return save(kv, KEYS.economyCommands, doc); }
