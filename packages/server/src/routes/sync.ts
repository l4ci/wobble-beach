import { ROUTES, SYNC_FUTURE_SKEW_MS, UNKNOWN_DEVICE, decodeStats, growthViolations, validateCurrentDoc, type PushResult } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import { AuthError } from '../http/auth';
import type { SyncDoc } from '../store';

const PULL_LIMIT = 500;
const CURSOR = /^(0|[1-9][0-9]*)$/;

export function syncRoutes(app: FastifyInstance, { store, signal, auth }: AppDeps, limits: Limits, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const now = signal?.now ?? auth?.now ?? Date.now;
  // `surface: 'device'` names the status table of the linked-guest denial (409 account-linked). No route-level rateLimit config: both routes use the plugin's shared per-device budget (see app.ts).
  app.post(ROUTES.syncPush.path, { config: { surface: 'device' as const } }, async (req, reply) => {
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
      // A save dated beyond the skew would win last-write-wins forever, so it is rejected (the push reports it as invalid).
      const v = validateCurrentDoc(d as SyncDoc);
      if (v && v.updatedAt <= horizon) valid.push(v);
      else if (d !== null && typeof d === 'object' && typeof (d as { key?: unknown }).key === 'string') invalid.push((d as { key: string }).key);
    }
    const grown = await withinGrowth(device, valid);
    valid = grown.kept; invalid.push(...grown.rejected);
    // A QuotaError (storage bound reached, nothing of this push stored) and an AccountSaveError reach the error handler.
    const res = await store.upsert(device, valid, { maxDocs: limits.maxDocsPerDevice, maxBytes: limits.maxBytesPerDevice });
    const out: PushResult = { accepted: res.accepted, rejected: res.rejected, invalid };
    return out;
  });

  /** Rejects a stats document whose gold or XP grew faster than the per-day limits since the stored version. Read outside the upsert transaction: two concurrent pushes can each pass, so this bounds a push, not a device's total. */
  async function withinGrowth(device: string, docs: SyncDoc[]): Promise<{ kept: SyncDoc[]; rejected: string[] }> {
    const stats = docs.filter(d => d.body !== null && d.key.startsWith('stats:'));
    if (!stats.length) return { kept: docs, rejected: [] };
    const stored = new Map((await store.current(device, stats.map(d => d.key))).map(d => [d.key, d]));
    const rejected: string[] = [];
    const kept = docs.filter(d => {
      const prev = stored.get(d.key);
      if (!prev || prev.body === null || d.body === null || !stats.includes(d)) return true;
      if (d.updatedAt <= prev.updatedAt) return true; // loses last-write-wins anyway
      const ok = !growthViolations(decodeStats(JSON.stringify(prev.body)), decodeStats(JSON.stringify(d.body)), d.updatedAt - prev.updatedAt).length;
      if (!ok) rejected.push(d.key);
      return ok;
    });
    return { kept, rejected };
  }

  app.get(ROUTES.syncPull.path, { config: { surface: 'device' as const } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    const raw = (req.query as { since?: string }).since;
    const since = raw === undefined ? 0 : CURSOR.test(raw) ? Number(raw) : NaN;
    // Safe integer only: anything past 2^53 cannot be represented exactly and would overflow the bigint comparison.
    if (!Number.isSafeInteger(since)) return reply.code(400).send({ error: 'bad since' });
    return store.since(device, since, PULL_LIMIT);
  });
}
