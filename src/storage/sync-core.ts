import { isRecord, type Outbox, type Proof, type Stamp } from './sync-state-codec';
import { projectProfile, validateDoc, wins } from './sync-docs';
import { parseDocKey } from './doc-keys';
import { normStats } from './stats-codec';
import { mergeLinkJoins } from '../profile/stats';
import { claimCeiling, claimGoldBetween } from '../profile/achievements';
import { applyAward } from '../profile/economy';
import type { DocKey, SyncDoc } from '@wobble/shared/protocol';
import type { Profile, ProfileStats } from '../config/types';

/**
 * The pure part of the sync layer: versions, proofs, hashes and the merge of two pages' outboxes. Nothing here reads a
 * store, a clock or the network; `SyncingRepository` supplies the inputs and performs the effects.
 */

/** Proof hash of a deletion. */
export const DEL = 'del';

export const snapshot = (profiles: Profile[]): Map<string, string> => new Map(profiles.map(p => [p.id, JSON.stringify(projectProfile(p))]));

/**
 * `updatedAt` from the stamp alone; it never reads the clock. Confirmed: its `t` (a hash mismatch can only come from a
 * write outside this layer, and `t` is still the last confirmed time). Pending and the stored body matches the intended
 * hash (absence for a deletion): the write happened, so its own `t`. Pending without a match: the write never happened
 * (crash or failed write after the mark), so the previous confirmed `t`; the stored body is the old one and keeps the
 * time it already had. Without any proven version: 0, which only an absent body (a tombstone) ever goes out with:
 * callers give a present pre-sync body (`isPresync`) the seed's clock version instead.
 */
export function pushTime(s: Stamp | undefined, h: string): number {
  return provenVersion(s, h) ?? 0;
}

/**
 * Pre-sync data: a body with no proven version whose stamp is absent or records that the body under it was pre-sync. It
 * gets the seed's semantics (a clock reading). Every pending stamp this version writes carries `prev` or `presync`, and
 * one loaded without either is pre-T5 metadata that `readStamp` migrates to `presync`.
 */
export function isPresync(s: Stamp | undefined, h: string): boolean {
  return provenVersion(s, h) === undefined && (!s || !!s.presync);
}

/**
 * The version proven for a stored body with hash `h`: a confirmed stamp's `t`, a pending stamp's own or carried proof
 * that matches, else its `prev` (the stored body is the previously confirmed one). `undefined` when there is none: no
 * stamp, or a pending stamp with neither a matching proof nor a `prev`, so the body was never versioned here.
 */
export function provenVersion(s: Stamp | undefined, h: string): number | undefined {
  if (!s) return undefined;
  if (!s.pending) return s.t;
  return provenT(s, h) ?? s.prev;
}

/**
 * Proofs a replacement stamp with intended hash `h` must carry from `old` (unresolved, newest first). Lossless dedupe:
 * proofs with the new `h` are shadowed by the new stamp (same body, later time), and per hash only the newest is ever
 * matched, so older duplicates are dropped.
 */
export function carry(old: Stamp, h: string): Proof[] {
  const seen = new Set([h]);
  const out: Proof[] = [];
  for (const p of [{ t: old.t, h: old.h }, ...(old.proofs ?? [])]) if (!seen.has(p.h)) { seen.add(p.h); out.push(p); }
  return out;
}

/** `t` of the newest pending write (own, then unresolved older proofs) whose body hash is `h`. */
export function provenT(s: Stamp, h: string): number | undefined {
  if (s.h === h) return s.t;
  return s.proofs?.find(p => p.h === h)?.t;
}

/** A pending stamp resolved against a readable stored body: confirmed if it proves its own write, else proofs dropped. */
export function resolve(key: DocKey, s: Stamp, r: { body: unknown } | null): Stamp {
  const h = docHash(key, r === null ? null : r.body);
  if (s.h === h) return { t: s.t, h };
  const prev = provenT(s, h) ?? s.prev;
  return { t: s.t, h: s.h, pending: true, ...(prev !== undefined ? { prev } : {}), ...(prev === undefined && s.presync ? { presync: true as const } : {}) };
}

/**
 * Proof hash of a document body, independent of serialisation details: the body is normalised the way the codecs load
 * it (`validateDoc`: profile defaults, stats over defaults, streak fields) and hashed with sorted keys. A body that does
 * not validate is hashed as is, canonically. `null` (absent) is `'del'`.
 */
export function docHash(key: DocKey, body: unknown): string {
  if (body === null) return DEL;
  return hash(canonical(validateDoc({ key, body, updatedAt: 0 })?.body ?? body));
}


/** JSON value with object keys sorted recursively, so property order never changes the hash. */
export function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (!isRecord(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])]));
}

/** This instance's outbox in memory: marks with their versions, and stamps. */
export type Mine = { keys: Map<DocKey, number>; stamps: Map<DocKey, Stamp> };
/**
 * What this instance last read from or wrote to `bv.sync`, the baseline of its own changes: stamps serialized, and the
 * marks with this instance's mark version at that time.
 */
export type Synced = { stamps: Map<DocKey, string>; keys: Map<DocKey, number> };

/** Stamps compare by their serialized form; `undefined` stands for no stamp. */
export const stampText = (s: Stamp | undefined): string | undefined => (s === undefined ? undefined : JSON.stringify(s));

export const syncedOf = (stamps: Map<DocKey, Stamp>, marks: Map<DocKey, number>): Synced => ({
  stamps: new Map([...stamps].map(([key, stamp]) => [key, JSON.stringify(stamp)])),
  keys: new Map(marks),
});

/** Nobody wrote `key` since the baseline: its stored stamp is still the one this instance last synced (or both absent). */
function stampUnchanged(stored: Outbox, key: DocKey, synced: Synced): boolean {
  return stampText(stored.stamps.get(key)) === synced.stamps.get(key);
}

/**
 * Apply what `mine` changed since `synced` on top of the freshly read `stored` outbox, so another instance's marks and
 * stamps survive. A mark is set whenever this instance changed the key since the baseline (new mark version or new
 * stamp): the baseline listing the key does not mean the store still does, since another instance's ack may have
 * removed it, and the newer local document then has to stay marked. A mark is removed only if this instance dropped
 * it and the key's stored stamp is still the one it synced: a different stamp means another instance wrote the key
 * meanwhile (for example re-set the mark during this instance's push), and that write still has to go out. An entry
 * this instance did not change stays as stored.
 */
export function mergeOutbox(stored: Outbox, mine: Mine, synced: Synced): Outbox {
  const keys = new Set(stored.keys), stamps = new Map(stored.stamps);
  const changed = (key: DocKey): boolean => stampText(mine.stamps.get(key)) !== synced.stamps.get(key);
  for (const [key, stamp] of mine.stamps) if (changed(key)) stamps.set(key, stamp);
  for (const key of synced.stamps.keys()) if (!mine.stamps.has(key)) stamps.delete(key);
  for (const [key, version] of mine.keys) if (synced.keys.get(key) !== version || changed(key)) keys.add(key);
  for (const key of synced.keys.keys()) {
    if (mine.keys.has(key)) continue;
    if (stampUnchanged(stored, key, synced)) keys.delete(key);
  }
  return { keys, stamps };
}

/**
 * The caller's profile changes (`before` -> `after`: edits, additions, removals) applied to the stored list. Stored order
 * stays, additions go last; everything the caller did not touch stays as stored.
 */
export function rebase(stored: Profile[], mine: Profile[], before: Map<string, string>, after: Map<string, string>): Profile[] {
  const out = [...stored];
  for (const p of mine) {
    if (before.get(p.id) === after.get(p.id)) continue;
    const i = out.findIndex(q => q.id === p.id);
    if (i < 0) out.push(p); else out[i] = p;
  }
  return out.filter(p => !(before.has(p.id) && !after.has(p.id)));
}

export const order = (list: Profile[], id: string): number => { const i = list.findIndex(p => p.id === id); return i < 0 ? list.length : i; };

/** Non-cryptographic 53-bit string hash (cyrb53): detects "body changed since it was stamped". */
export function hash(body: unknown): string {
  const str = JSON.stringify(body);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/* ---- Run state: pause, failure counting and the status the host sees ---- */

export type SyncStatus = { kind: 'failing' } | { kind: 'ok' };
const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
const FAILING_AFTER = 5;

/**
 * `active`: this page owns the network. `suspended`: the cloud was switched off for this page's lifetime (the server
 * answered 410 or the account handover paused it); nothing re-activates it. `net` and `outbox` are the two causes of
 * `failing` (pushes keep failing; `bv.sync` cannot be read or written); `reported` is the status last emitted.
 */
export interface SyncFlow { active: boolean; suspended: boolean; failures: number; net: boolean; outbox: boolean; reported: boolean }
export type SyncEvent =
  | { type: 'check' }
  | { type: 'pushed' }
  /** A push or pull round failed. `status` is the HTTP status if the server answered; `backoff` false: no retry timer. */
  | { type: 'failed'; status?: number; backoff: boolean }
  | { type: 'outbox'; ok: boolean }
  /** `bv.sync` could not be read for a merge: failing, but only reported with the next event. */
  | { type: 'outboxUnreadable' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'suspend' };
export type SyncEffect = { type: 'notify'; status: SyncStatus } | { type: 'arm'; ms: number };

export const initialFlow = (): SyncFlow => ({ active: true, suspended: false, failures: 0, net: false, outbox: false, reported: false });

/** One step of the run state: the next state and what the shell has to do. Pure. */
export function reduce(flow: SyncFlow, event: SyncEvent): { flow: SyncFlow; effects: SyncEffect[] } {
  const next = { ...flow };
  const effects: SyncEffect[] = [];
  let report = true;
  switch (event.type) {
    case 'check': break;
    case 'pushed': next.failures = 0; next.net = false; break;
    case 'failed': {
      next.failures++;
      if (next.failures >= FAILING_AFTER || event.status === 401 || event.status === 413) next.net = true;
      // 401: the server does not know this device. Nothing here can fix that; the host starts over with a new device
      // on the next boot (reset + seed), so no timer keeps knocking.
      if (event.backoff && event.status !== 401) {
        notifyOf(next, effects);
        effects.push({ type: 'arm', ms: Math.min(BACKOFF_BASE_MS * 2 ** (next.failures - 1), BACKOFF_MAX_MS) });
        return { flow: next, effects };
      }
      break;
    }
    case 'outbox': next.outbox = !event.ok; break;
    case 'outboxUnreadable': next.outbox = true; report = false; break;
    case 'pause': next.active = false; report = false; break;
    case 'resume': if (!next.suspended) next.active = true; report = false; break;
    case 'suspend': next.active = false; next.suspended = true; report = false; break;
  }
  if (report) notifyOf(next, effects);
  return { flow: next, effects };
}

/** Emit on transitions only: failing once, ok once on recovery. */
function notifyOf(flow: SyncFlow, effects: SyncEffect[]): void {
  const want = flow.net || flow.outbox;
  if (want === flow.reported) return;
  flow.reported = want;
  effects.push({ type: 'notify', status: { kind: want ? 'failing' : 'ok' } });
}

/* ---- Decisions: what to do with a server document or an acknowledgement. Pure; the repository does the I/O. ---- */

/**
 * Raw local state of a document, classified by a single read: a parsed body, absent (tombstone), `'error'` (the read
 * threw or a migration is uncommitted: content unknown, transient) or `'corrupt'` (read fine, unparseable or of the
 * wrong shape: final). Push skips both; seed and merge treat them differently.
 */
export type Raw = { body: unknown } | null | 'error' | 'corrupt';

/**
 * Stats documents merge last-write-wins except two fields: `linkJoins`, a set the invite achievement counts (both devices' hashes
 * survive), and `achClaims`, the claimed achievement tiers (the higher tier wins per id, so a claim never pays twice, #1406).
 * A tier only the loser claimed was paid only into the loser's gold, so the winner gets that tier's table gold through
 * `applyAward` (gold and lifetime gold alike); a tier both claimed adds nothing, and a second merge finds nothing new.
 * Returns the winner's body with the merged fields when the loser adds to either, else null (plain LWW; order alone never writes).
 */
export function unionedStats(server: SyncDoc, local: Raw, serverWins: boolean): ProfileStats | null {
  if (parseDocKey(server.key)?.kind !== 'stats' || server.body === null || local === null || local === 'error' || local === 'corrupt') return null;
  const theirs = normStats(server.body), mine = normStats(local.body);
  const [winner, loser] = serverWins ? [theirs, mine] : [mine, theirs];
  const merged = mergeLinkJoins(loser.linkJoins, winner.linkJoins);
  const known = new Set(winner.linkJoins);
  const joinsGrow = merged.some(h => !known.has(h)); // same set in any order, or a subset, adds nothing
  // A loser's claim counts only up to the tier its own statistics reach, so a crafted claim pays nothing. Wardrobe and sets
  // are decided by the inventory, which this merge does not have: capping them by the statistics would drop a real claim
  // and its gold, so they are capped by the tier count only (`claimCeiling`).
  const claimsGrow = Object.entries(loser.achClaims ?? {}).map(([id, tier]) => [id, Math.min(tier, claimCeiling(id, loser))] as const)
    .filter(([id, tier]) => tier > (winner.achClaims?.[id] ?? 0));
  if (!joinsGrow && !claimsGrow.length) return null;
  const out: ProfileStats = {
    ...winner,
    ...(joinsGrow ? { linkJoins: merged } : {}),
    ...(claimsGrow.length ? { achClaims: { ...winner.achClaims, ...Object.fromEntries(claimsGrow) } } : {}),
  };
  const gold = claimsGrow.reduce((n, [id, tier]) => n + claimGoldBetween(id, winner.achClaims?.[id] ?? 0, tier), 0);
  applyAward(out, { gold, xp: 0 });
  return out;
}

/**
 * What a pulled server document does to a readable local one (`local`: the local body at its proven version, `raw` the
 * stored state it came from). `union`: store the merged stats body as a new local write. `keepLocal`: the local version
 * wins, a mark is pushed as it is. `skip`: both are absent, only the server version is recorded. `adopt`: the server
 * document replaces the local one.
 */
export type ServerDocDecision = { kind: 'union'; body: ProfileStats } | { kind: 'keepLocal' } | { kind: 'skip' } | { kind: 'adopt' };
export function decideServerDoc(server: SyncDoc, local: SyncDoc, raw: Raw): ServerDocDecision {
  const serverWins = wins(server, local);
  const body = unionedStats(server, raw, serverWins);
  if (body) return { kind: 'union', body };
  if (!serverWins) return { kind: 'keepLocal' };
  if (local.body === null && server.body === null) return { kind: 'skip' };
  return { kind: 'adopt' };
}

/**
 * Marks an acknowledgement takes back: the accepted keys whose mark is still the version that was sent. A key saved again
 * meanwhile has a newer mark version and stays marked for the next push.
 */
export function ackedMarks(accepted: readonly DocKey[], sent: ReadonlyMap<DocKey, number>, marks: ReadonlyMap<DocKey, number>): DocKey[] {
  return accepted.filter(key => { const v = sent.get(key); return v !== undefined && marks.get(key) === v; });
}
