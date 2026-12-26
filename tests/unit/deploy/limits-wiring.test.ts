import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, DEFAULT_POOL_CONFIG, SIGNAL_PING_MS, TURN_REQUESTS_PER_ADDRESS, TURN_TTL_SECONDS } from '../../../packages/server/src/config';

/** Guards for #711 (open files vs. socket cap, ping interval in text) and #708 (relay quota, credential lifetime). */

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const compose = read('deploy/docker-compose.yml');
const apiBlock = compose.slice(compose.indexOf('\n  api:'), compose.indexOf('\n  db:'));

describe('api open-files limit (#711)', () => {
  const nofile = /nofile:\s*\{\s*soft:\s*(\d+),\s*hard:\s*(\d+)\s*\}/.exec(apiBlock);

  it('sets nofile on the api service', () => {
    expect(nofile).not.toBeNull();
  });

  it('keeps the default total socket cap well below the limit', () => {
    const soft = Number(nofile![1]);
    const hard = Number(nofile![2]);
    expect(soft).toBeLessThanOrEqual(hard);
    // One descriptor per /signal socket, plus the pool, listeners, files and headroom: the cap may use at most a quarter.
    expect(DEFAULT_LIMITS.signalSocketsTotal + DEFAULT_POOL_CONFIG.max).toBeLessThanOrEqual(soft / 4);
  });
});

describe('ping interval in text (#711)', () => {
  it('quotes the real interval in the Caddy files and docs', () => {
    const seconds = SIGNAL_PING_MS / 1000;
    for (const file of ['deploy/Caddyfile', 'deploy/caddy/wobble-beach.fun.caddy', 'docs/deploy.md']) {
      const text = read(file);
      expect(text, file).toContain(`${seconds} s`);
    }
  });
});

describe('relay limits (#708)', () => {
  it('caps allocations per username at 2', () => {
    expect(compose).toMatch(/--user-quota=2\b/);
  });

  it('keeps the total quota below the number of relay ports', () => {
    const min = Number(/--min-port=(\d+)/.exec(compose)![1]);
    const max = Number(/--max-port=(\d+)/.exec(compose)![1]);
    const total = Number(/--total-quota=(\d+)/.exec(compose)![1]);
    expect(total).toBeLessThan(max - min + 1);
    expect(total).toBeGreaterThan(Number(/--user-quota=(\d+)/.exec(compose)![1]));
  });

  it('caps the combined relay bandwidth at the old ceiling without capping the pool (#708)', () => {
    const OLD_CEILING = 80 * 200000; // total quota times max-bps before the wider pool
    const MEASURED_PEAK = 15700; // bytes/s per direction of one relayed match, measured locally on 2026-11-11 (docs/deploy.md)
    const capacity = Number(/--bps-capacity=(\d+)/.exec(compose)?.[1]);
    const perSession = Number(/--max-bps=(\d+)/.exec(compose)![1]);
    const total = Number(/--total-quota=(\d+)/.exec(compose)![1]);
    const ports = Number(/--max-port=(\d+)/.exec(compose)![1]) - Number(/--min-port=(\d+)/.exec(compose)![1]) + 1;
    expect(capacity).toBeGreaterThan(0);
    expect(capacity).toBeLessThanOrEqual(OLD_CEILING);
    expect(perSession).toBeGreaterThanOrEqual(4 * MEASURED_PEAK);
    // coturn reserves max-bps per allocation from the capacity: fewer fitting sessions than the total quota cap the pool.
    expect(Math.floor(capacity / perSession)).toBeGreaterThanOrEqual(total);
    expect(total).toBeLessThan(ports);
    expect(read('docs/deploy.md')).toContain(`--bps-capacity=${capacity}`);
  });

  it('names the compose port range in the docs firewall step and the compose comment', () => {
    const min = /--min-port=(\d+)/.exec(compose)![1];
    const max = /--max-port=(\d+)/.exec(compose)![1];
    expect(read('docs/deploy.md')).toContain(`**${min}–${max}/UDP**`);
    expect(compose).toContain(`${min}-${max}`);
  });

  it('states the request limit per address the server uses', () => {
    const docs = read('docs/deploy.md');
    expect(docs).toContain(`**${TURN_REQUESTS_PER_ADDRESS} credential requests per address per rolling hour**`);
    expect(docs).toContain(`| \`TURN_REQUESTS_PER_ADDRESS\` | ${TURN_REQUESTS_PER_ADDRESS} credential requests per address per hour`);
    expect(read('deploy/.env.example')).toContain(`${TURN_REQUESTS_PER_ADDRESS} credential requests/address/hour`);
    expect(read('docs/online.md')).toContain(`at most ${TURN_REQUESTS_PER_ADDRESS} credential requests/hour`);
  });

  it('states the credential lifetime the server uses', () => {
    expect(TURN_TTL_SECONDS).toBe(300);
    expect(read('deploy/.env.example')).toContain(`(${TURN_TTL_SECONDS} seconds)`);
    expect(read('docs/deploy.md')).toContain(`**${TURN_TTL_SECONDS} seconds**`);
  });
});
