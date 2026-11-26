import { ROUTES, SYNC_FUTURE_SKEW_MS, previousSavePath, gateLevelItems, UNKNOWN_DEVICE, decodeStats, growthStep, validateCurrentDoc, type PushResult } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import { AuthError } from '../http/auth';
import type { GrowthGuard, SyncDoc } from '../store';

const PULL_LIMIT = 500;
const CURSOR = /^(0|[1-9][0-9]*)$/;

export function syncRoutes(app: FastifyInstance, { store, signal, auth }: AppDeps, limits: Limits, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const now = signal?.now ?? auth?.now ?? Date.now;
  // `surface: 'device'` names the status table of the linked-guest denial (409 account-linked). No route-level rateLimit config: both routes use the plugin's shared per-device budget (see app.ts).
  // Served under the current and the previous prefix alike; app.ts answers the previous one 426 while the economy is live.
  for (const path of [ROUTES.syncPush.path, previousSavePath(ROUTES.syncPush.path)]) app.post(path, { config: { surface: 'device' as const } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    if (!ROUTES.syncPush.req(req.body)) return reply.code(400).send({ error: 'docs required' });
    const { docs } = req.body;
    if (docs.length > limits.maxDocsPerPush) return reply.code(413).send({ error: 'too many docs' });

    let valid: SyncDoc[] = [];
    const invalid: string[] = [];
    const horizon = now() + SYNC_FUTURE_SKEW_MS;
    for (const d of docs) {
      // The shared validateCurrentDoc is the one rule (client and server): it also requires a safe non-negative integer updatedAt.
      // A save dated beyond the skew would win last-write-wins forever, so its date is clamped to server now + skew: a device with a fast clock keeps syncing.
      const v = validateCurrentDoc(d as SyncDoc);
      if (v) valid.push(v.updatedAt > horizon ? { ...v, updatedAt: horizon } : v);
      else if (d !== null && typeof d === 'object' && typeof (d as { key?: unknown }).key === 'string') invalid.push((d as { key: string }).key);
    }
    valid = await gateItems(device, valid);
    // A QuotaError (storage bound reached, nothing of this push stored) and an AccountSaveError reach the error handler.
    // The growth guard runs inside the store's transaction, on winning docs only (a doc that loses last-write-wins is reported as `rejected` there), so concurrent pushes cannot each take the allowance.
    const at = now();
    const refused: string[] = [];
    const guard: GrowthGuard = (d, base) => {
      if (d.body === null || !d.key.startsWith('stats:')) return null;
      const next = growthStep(base, decodeStats(JSON.stringify(d.body)), at);
      if (!next) { refused.push(d.key); return false; }
      return next;
    };
    const res = await store.upsert(device, valid, { maxDocs: limits.maxDocsPerDevice, maxBytes: limits.maxBytesPerDevice }, guard);
    invalid.push(...refused);
    const out: PushResult = { accepted: res.accepted, rejected: res.rejected, invalid };
    return out;
  });

  /** Drops level-gated items above the level of the profile's XP: from the stats document of the push, else from the stored one. */
  async function gateItems(device: string, docs: SyncDoc[]): Promise<SyncDoc[]> {
    const inBatch = new Set(docs.map(d => d.key));
    const need = docs.filter(d => d.body !== null && d.key.startsWith('profile:')).map(d => `stats:${d.key.slice('profile:'.length)}` as SyncDoc['key']).filter(k => !inBatch.has(k));
    const known = new Map<string, number>();
    if (need.length) for (const d of await store.current(device, need)) if (d.body !== null) known.set(d.key.slice('stats:'.length), decodeStats(JSON.stringify(d.body)).xp);
    return gateLevelItems(docs, known);
  }

  for (const path of [ROUTES.syncPull.path, previousSavePath(ROUTES.syncPull.path)]) app.get(path, { config: { surface: 'device' as const } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    const raw = (req.query as { since?: string }).since;
    const since = raw === undefined ? 0 : CURSOR.test(raw) ? Number(raw) : NaN;
    // Safe integer only: anything past 2^53 cannot be represented exactly and would overflow the bigint comparison.
    if (!Number.isSafeInteger(since)) return reply.code(400).send({ error: 'bad since' });
    return store.since(device, since, PULL_LIMIT);
  });
}
