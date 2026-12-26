import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createTurnCredentials } from '../src/turn-credentials';
import { parseRelayAllocations, createRelayOccupancy } from '../src/turn-occupancy';
import { TURN_RELAY_ALLOCATIONS_MAX, TURN_REQUESTS_PER_ADDRESS } from '../src/config';
const config = { urls: ['turn:relay.example:3478'], secret: 'a'.repeat(32) };

describe('real relay occupancy', () => {
  it('refuses a new username as global when coturn reports a full relay, but keeps live reuse', () => {
    let now = 1_800_000_000_000;
    let allocations: number | undefined = 0;
    const refused: string[] = [];
    const pool = createTurnCredentials(config, () => now, r => refused.push(r), () => allocations);
    const first = pool.issue('a')![0]!.username!;
    allocations = TURN_RELAY_ALLOCATIONS_MAX;
    expect(pool.issue('b')).toBeUndefined();
    expect(refused).toEqual(['global']);
    expect(pool.issue('a', first)![0]!.username).toBe(first);
    allocations = TURN_RELAY_ALLOCATIONS_MAX - 1;
    expect(pool.issue('b')).toHaveLength(1);
  });
  it('falls back to the ledger alone when occupancy is unknown', () => {
    const pool = createTurnCredentials(config, () => 1_800_000_000_000, undefined, () => undefined);
    expect(pool.issue('a')).toHaveLength(1);
  });
  it('keeps the documented request limit per address', () => {
    expect(TURN_REQUESTS_PER_ADDRESS).toBe(240);
  });
  it('parses coturn prometheus allocations, summing labelled series', () => {
    const text = '# TYPE turn_total_allocations gauge\nturn_total_allocations{type="UDP"} 120\nturn_total_allocations{type="TCP"} 3\nturn_traffic_rcvp 9\n';
    expect(parseRelayAllocations(text)).toBe(123);
    expect(parseRelayAllocations('nothing here')).toBeUndefined();
  });
  it('polls, goes stale on failure and recovers', async () => {
    let now = 0;
    let body: string | Error = 'turn_total_allocations 200\n';
    const occ = createRelayOccupancy({ url: 'http://x/metrics', now: () => now, fetchText: async () => { if (body instanceof Error) throw body; return body; }, intervalMs: 5_000, staleMs: 15_000 });
    expect(occ.read()).toBeUndefined();
    await occ.poll();
    expect(occ.read()).toBe(200);
    body = new Error('down'); now = 10_000; await occ.poll();
    expect(occ.read()).toBe(200);
    now = 20_000;
    expect(occ.read()).toBeUndefined();
    body = 'turn_total_allocations 5\n'; await occ.poll();
    expect(occ.read()).toBe(5);
  });
  it('matches the relay full threshold to coturn --total-quota and enables the metrics endpoint', () => {
    const compose = readFileSync(new URL('../../../deploy/docker-compose.yml', import.meta.url), 'utf8').split('\n').filter(l => !l.trimStart().startsWith('#')).join('\n');
    expect(Number(/--total-quota=(\d+)/.exec(compose)?.[1])).toBe(TURN_RELAY_ALLOCATIONS_MAX);
    expect(compose).toContain('--prometheus-address=');
    expect(compose).toContain('TURN_METRICS_URL');
  });
});
