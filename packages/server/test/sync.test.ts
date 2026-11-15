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

describe('sync sanity limits', () => {
  async function client(now = () => 1_000_000_000_000) {
    let n = 0;
    const a = await buildApp({ store: memoryStore(), hashSecret: s => createHash('sha256').update(s).digest('hex'), newSecret: () => `secret-${++n}`, signal: { now } });
    const { secret } = (await a.inject({ method: 'POST', url: '/devices' })).json<{ secret: string }>();
    const push = async (docs: unknown[]) => (await a.inject({ method: 'POST', url: '/v3/sync', headers: { authorization: `Bearer ${secret}` }, payload: { docs } })).json<{ accepted: string[]; invalid: string[] }>();
    return { push };
  }
  const NOW = 1_000_000_000_000;
  it('rejects an updatedAt far in the future and accepts one within the skew', async () => {
    const { push } = await client();
    expect(await push([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: NOW + 3_600_000 }])).toMatchObject({ accepted: [], invalid: ['streak:2'] });
    expect(await push([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: NOW + 60_000 }])).toMatchObject({ accepted: ['streak:2'], invalid: [] });
  });
  it('rejects implausible stats', async () => {
    const { push } = await client();
    expect(await push([{ key: 'stats:p1', body: { ...newProfileStats(), gold: 1e7, goldEarned: 10 }, updatedAt: NOW }])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
  });
  it('limits gold and XP growth per day against the stored version', async () => {
    const { push } = await client();
    const DAY = 86_400_000;
    expect((await push([{ key: 'stats:p1', body: { ...newProfileStats(), gold: 100, xp: 100 }, updatedAt: NOW - 2 * DAY }])).accepted).toEqual(['stats:p1']);
    expect(await push([{ key: 'stats:p1', body: { ...newProfileStats(), gold: 100 + 60_000, xp: 100 }, updatedAt: NOW - DAY }])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
    expect((await push([{ key: 'stats:p1', body: { ...newProfileStats(), gold: 100 + 40_000, xp: 100 + 40_000 }, updatedAt: NOW - DAY }])).accepted).toEqual(['stats:p1']);
  });
});
