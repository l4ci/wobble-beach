import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeStats, newProfileStats } from '@wobble/shared';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';

async function app() {
  let n = 0;
  return await buildApp({
    store: memoryStore(),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => `secret-${++n}`,
  });
}

describe('sync round trip', () => {
  it('registers a device, pushes streak:2 and stats, pulls them back through the shared codec', async () => {
    const a = await app();
    const reg = await a.inject({ method: 'POST', url: '/devices' });
    expect(reg.statusCode).toBe(201);
    const { secret } = reg.json<{ deviceId: string; secret: string }>();
    const auth = { authorization: `Bearer ${secret}` };

    const stats = { ...newProfileStats(), games: 7 };
    const push = await a.inject({
      method: 'POST', url: '/v3/sync', headers: auth,
      payload: { docs: [
        { key: 'streak:2', body: { cur: 3, best: 5 }, updatedAt: 100 },
        { key: 'stats:p1', body: stats, updatedAt: 101 },
      ] },
    });
    expect(push.statusCode).toBe(200);
    expect(push.json()).toEqual({ accepted: ['streak:2', 'stats:p1'], rejected: [], invalid: [] });

    const pull = await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: auth });
    expect(pull.statusCode).toBe(200);
    const { docs, cursor } = pull.json<{ docs: { key: string; body: unknown }[]; cursor: number }>();
    expect(cursor).toBeGreaterThan(0);
    expect(docs.find(d => d.key === 'streak:2')?.body).toEqual({ cur: 3, best: 5 });
    expect(decodeStats(JSON.stringify(docs.find(d => d.key === 'stats:p1')?.body))).toEqual(stats);
  });

  it('rejects requests without a valid device secret', async () => {
    const r = await (await app()).inject({ method: 'GET', url: '/v3/sync?since=0', headers: { authorization: 'Bearer nope' } });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ error: 'unknown-device' });
  });

  it('answers a plain unauthorized when no bearer is sent, and unknown-device on both sync routes for an unknown one', async () => {
    const a = await app();
    const bare = await a.inject({ method: 'GET', url: '/v3/sync?since=0' });
    expect([bare.statusCode, bare.json()]).toEqual([401, { error: 'unauthorized' }]);
    const push = await a.inject({ method: 'POST', url: '/v3/sync', headers: { authorization: 'Bearer nope' }, payload: { docs: [] } });
    expect([push.statusCode, push.json()]).toEqual([401, { error: 'unknown-device' }]);
  });
});
