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
  const NOW = 1_000_000_000_000, DAY = 86_400_000;
  async function client() {
    let n = 0, t = NOW;
    const a = await buildApp({ store: memoryStore(() => t), hashSecret: s => createHash('sha256').update(s).digest('hex'), newSecret: () => `secret-${++n}`, signal: { now: () => t } });
    const { secret } = (await a.inject({ method: 'POST', url: '/devices' })).json<{ secret: string }>();
    const push = async (docs: unknown[]) => (await a.inject({ method: 'POST', url: '/v3/sync', headers: { authorization: `Bearer ${secret}` }, payload: { docs } })).json<{ accepted: string[]; invalid: string[] }>();
    const pull = async () => (await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: { authorization: `Bearer ${secret}` } })).json<{ docs: { key: string; body: any; updatedAt: number }[] }>().docs;
    return { push, pull, advance: (ms: number) => { t += ms; } };
  }
  const stats = (o: object, updatedAt = NOW) => ({ key: 'stats:p1', body: { ...newProfileStats(), ...o }, updatedAt });
  const profile = (inventory: string[]) => ({ key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: NOW });

  it('clamps an updatedAt far in the future to server now plus the skew', async () => {
    const { push, pull } = await client();
    expect((await push([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: NOW + 3_600_000 }])).accepted).toEqual(['streak:2']);
    expect((await pull())[0]!.updatedAt).toBe(NOW + 5 * 60_000);
  });
  it('rejects implausible stats', async () => {
    const { push } = await client();
    expect(await push([stats({ xp: 1e12 })])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
  });
  it('limits first pushes absolutely', async () => {
    const { push } = await client();
    expect(await push([stats({ gold: 3_000_000, goldEarned: 3_000_000 })])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
    expect((await push([stats({ gold: 150_000, goldEarned: 150_000, xp: 100_000 })])).accepted).toEqual(['stats:p1']);
    expect(await push([stats({ gold: 150_000, xp: 1 }, NOW + 1)])).toMatchObject({ invalid: ['stats:p1'] }); // gold above goldEarned (absent = 0)
  });
  it('measures elapsed time on the server: a tiny first updatedAt buys no allowance', async () => {
    const { push } = await client();
    expect((await push([stats({ xp: 100 }, 1)])).accepted).toEqual(['stats:p1']);
    expect(await push([stats({ xp: 1_000_000 }, NOW)])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
  });
  it('allows growth in proportion to server time, and gold only as far as goldEarned', async () => {
    const { push, advance } = await client();
    await push([stats({ gold: 100, goldEarned: 100, xp: 100 })]);
    expect(await push([stats({ gold: 40_000, goldEarned: 100, xp: 100 }, NOW + 1)])).toMatchObject({ invalid: ['stats:p1'] }); // gold without earnings
    expect((await push([stats({ gold: 40_100, goldEarned: 40_100, xp: 40_100 }, NOW + 2)])).accepted).toEqual(['stats:p1']);
    expect(await push([stats({ xp: 200_000, gold: 40_100, goldEarned: 40_100 }, NOW + 3)])).toMatchObject({ invalid: ['stats:p1'] });
    advance(5 * DAY);
    expect((await push([stats({ xp: 200_000, gold: 40_100, goldEarned: 40_100 }, NOW + 4)])).accepted).toEqual(['stats:p1']);
  });
  it('checks a doc that ties on updatedAt and wins on the body tie-break', async () => {
    const { push } = await client();
    await push([stats({ xp: 100 }, 7)]);
    expect(await push([stats({ xp: 9_000_000 }, 7)])).toMatchObject({ accepted: [], invalid: ['stats:p1'] });
  });
  it('gives many small pushes inside one day no more than the daily allowance', async () => {
    const { push, advance, pull } = await client();
    await push([stats({ xp: 0 })]);
    let accepted = 0;
    for (let i = 1; i <= 30; i++) { advance(60_000); accepted += (await push([stats({ xp: i * 5_000 }, NOW + i)])).accepted.length; }
    expect(accepted).toBe(10);
    expect((await pull())[0]!.body.xp).toBeLessThanOrEqual(50_000);
  });
  it('drops level-gated items using XP from the batch or from the stored stats document', async () => {
    const { push, pull } = await client();
    await push([profile(['crown:gold']), stats({ xp: 0 })]);
    expect((await pull()).find(d => d.key === 'profile:p1')!.body.inventory).not.toContain('crown:gold');
    await push([{ ...profile(['crown:gold']), updatedAt: NOW + 10 }]); // stats come from the store
    expect((await pull()).find(d => d.key === 'profile:p1')!.body.inventory).not.toContain('crown:gold');
  });
});
