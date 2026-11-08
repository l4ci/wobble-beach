import type { DocKey } from '../../packages/shared/src/protocol';

/**
 * Format of the device-local `bv.sync` value and of the raw documents the sync layer reads: decode, validation and
 * the pre-T5 stamp migration live here, so the repository only orchestrates. Nothing here touches a store.
 */

/** A document's `updatedAt` with the proof hash of the body written at it (`'del'` for a deletion). */
export interface Proof { t: number; h: string }
/**
 * A document's stamp as written into `bv.sync` together with its mark, before the document itself.
 * Pending (`pending: true`): the write is announced but not confirmed; `h` is the proof hash of the intended body.
 * `prev` is the last confirmed `t` of the key, if the outbox had one. `proofs` holds older pending writes, newest
 * first, that were replaced while the stored body could not be read. Confirmed: `h` is the hash of the written body.
 * `presync` (pending only): there is no `prev` to fall back to, because the body before this write had no proven
 * version (pre-sync data).
 */
export interface Stamp extends Proof { pending?: true; prev?: number; proofs?: Proof[]; presync?: true }
export type Outbox = { keys: Set<DocKey>; stamps: Map<DocKey, Stamp> };
/** Everything a boot reads from `bv.sync`. */
export interface SyncState { seeded: boolean; cursor: number; outbox: Outbox }

const DOC_KEY = /^(profile|stats|streak):/;

export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The server cursor: a non-negative safe integer, else 0. */
export function readCursor(v: unknown): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
}

/** The whole `bv.sync` value as an object to edit; absent, corrupt or non-object input gives an empty one. */
export function parseSyncRest(raw: string | null): Record<string, unknown> {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? { ...parsed } : {};
  } catch { return {}; }
}

/** What a boot reads from `bv.sync`; corrupt input yields an empty state. */
export function decodeSyncState(raw: string): SyncState {
  const rest = parseSyncRest(raw);
  return { seeded: rest.seeded === true, cursor: readCursor(rest.cursor), outbox: decodeOutbox(rest) };
}

/** The valid marks and stamps in a `bv.sync` object; anything else in it is not this layer's to keep. */
export function decodeOutbox(rest: Record<string, unknown>): Outbox {
  const keys = new Set<DocKey>(), stamps = new Map<DocKey, Stamp>();
  if (Array.isArray(rest.keys)) for (const key of rest.keys) if (typeof key === 'string' && DOC_KEY.test(key)) keys.add(key as DocKey);
  if (isRecord(rest.stamps)) {
    for (const [key, s] of Object.entries(rest.stamps)) {
      const stamp = readStamp(s);
      if (DOC_KEY.test(key) && stamp) stamps.set(key as DocKey, stamp);
    }
  }
  return { keys, stamps };
}

/** Replace the outbox fields of a `bv.sync` object; empty ones are omitted, every other field stays. */
export function encodeOutbox(rest: Record<string, unknown>, outbox: Outbox): void {
  delete rest.keys; delete rest.stamps;
  if (outbox.keys.size > 0) rest.keys = [...outbox.keys];
  if (outbox.stamps.size > 0) rest.stamps = Object.fromEntries(outbox.stamps);
}

function readStamp(v: unknown): Stamp | null {
  if (!isRecord(v) || !Number.isFinite(v.t)) return null;
  const t = v.t as number;
  if (typeof v.h !== 'string') return null;
  if (v.pending !== true) return { t, h: v.h };
  const s: Stamp = { t, h: v.h, pending: true };
  if (Number.isFinite(v.prev)) s.prev = v.prev as number;
  // Pre-T5 metadata: T4 wrote pending stamps over unstamped bodies with neither `prev` nor `presync`. This version always
  // writes one of them, so such a stamp means pre-sync data under it. A proven write is unaffected: its hash matches first.
  if (v.presync === true || s.prev === undefined) s.presync = true;
  if (Array.isArray(v.proofs)) {
    const proofs = v.proofs.filter((p): p is Proof => isRecord(p) && Number.isFinite(p.t) && typeof p.h === 'string')
      .map(p => ({ t: p.t, h: p.h }));
    if (proofs.length) s.proofs = proofs;
  }
  return s;
}

/** A stored stats or streak value: an object body, or corrupt. */
export function parseRecord(raw: string): { body: unknown } | 'corrupt' {
  try { const body: unknown = JSON.parse(raw); return isRecord(body) ? { body } : 'corrupt'; } catch { return 'corrupt'; }
}

/** A stored `bv.identities` list by profile id (first entry wins); an unparseable or non-list value is corrupt. */
export function parseProfileList(raw: string): Map<string, unknown> | 'corrupt' {
  let list: unknown;
  try { list = JSON.parse(raw); } catch { return 'corrupt'; }
  if (!Array.isArray(list)) return 'corrupt';
  const byId = new Map<string, unknown>();
  for (const p of list) if (isRecord(p) && typeof p.id === 'string' && !byId.has(p.id)) byId.set(p.id, p);
  return byId;
}
