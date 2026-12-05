import { wins } from '@wobble/shared';
import { storedDoc } from './stored-save';
import { QuotaError, docBytes, type DeviceQuota, type DocKey, type GrowthBase, type GrowthGuard, type StoreResult, type SyncDoc } from './store';

/** A stored doc and its growth baseline, as an adapter holds it for one device. */
export interface PushRow { doc: SyncDoc; base: GrowthBase | null }

/** Doc count and bytes (`docBytes`) the device holds before the push. */
export interface PushTotals { count: number; bytes: number }

/** The device's limits and what it holds before the push. */
export interface PushQuota { limits: DeviceQuota; totals: PushTotals }

export interface PushPlan {
  result: StoreResult;
  /** Last accepted row per key, in first-accepted order: what the adapter writes. */
  writes: Map<DocKey, PushRow>;
}

/**
 * The push rule of every DocStore adapter; the adapters only read and write. Per doc in push order: LWW against the
 * stored or earlier accepted doc (`wins`, the client's rule), then the growth guard, then the quota. The quota holds
 * after every accepted step, not only for the whole push: a later shrink in the same push does not pay for an earlier
 * growth. Over a bound it throws `QuotaError` and the adapter stores none of the push.
 */
export function planPush(
  docs: readonly SyncDoc[],
  stored: (key: DocKey) => PushRow | undefined,
  quota?: PushQuota,
  guard?: GrowthGuard,
): PushPlan {
  const result: StoreResult = { accepted: [], rejected: [] };
  const writes = new Map<DocKey, PushRow>();
  let count = quota?.totals.count ?? 0, bytes = quota?.totals.bytes ?? 0;
  for (const d of docs) {
    const row = writes.get(d.key) ?? stored(d.key); // a later duplicate key in the same push sees the earlier one
    if (row && !wins(d, row.doc)) { result.rejected.push(storedDoc(row.doc)); continue; }
    const base = guard ? guard(d, row?.base ?? null) : null;
    if (base === false) continue; // refused by the growth guard: the route reports it
    if (quota) {
      count += row ? 0 : 1;
      bytes += docBytes(d) - (row ? docBytes(row.doc) : 0);
      if (count > quota.limits.maxDocs || bytes > quota.limits.maxBytes) throw new QuotaError('device quota exceeded');
    }
    writes.set(d.key, { doc: d, base });
    result.accepted.push(d.key);
  }
  return { result, writes };
}
