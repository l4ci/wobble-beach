import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { DEFAULT_POOL_CONFIG, loadPoolConfig } from '../src/config';
import { createPool } from '../src/db';
import { describeError } from '../src/error-log';
import { errorReply } from '../src/http/errors';

describe('846 pg pool hardening', () => {
  it('a checked-out client whose connection drops reports the error instead of crashing the process', () => {
    const seen: Error[] = [];
    const pool = createPool('postgres://user:secret@127.0.0.1:1/none', e => seen.push(e));
    const client = new EventEmitter() as unknown as pg.PoolClient;
    pool.emit('connect', client);
    // Without a listener, EventEmitter throws on 'error'; that would be an uncaught exception in the server.
    expect(() => (client as unknown as EventEmitter).emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow();
    expect(seen.map(e => e.message)).toEqual(['Connection terminated unexpectedly']);
    void pool.end();
  });

  it('sets pool size and the timeouts in one place', () => {
    const pool = createPool('postgres://127.0.0.1:1/none', () => undefined, { max: 3, connectionTimeoutMs: 111, statementTimeoutMs: 222, lockTimeoutMs: 333 });
    const options = (pool as unknown as { options: Record<string, unknown> }).options;
    expect(options).toMatchObject({ max: 3, connectionTimeoutMillis: 111, statement_timeout: 222 });
    void pool.end();
  });

  it('loadPoolConfig has conservative defaults, env overrides and rejects junk', () => {
    expect(loadPoolConfig({})).toEqual(DEFAULT_POOL_CONFIG);
    expect(loadPoolConfig({ PG_POOL_MAX: '4', PG_CONNECT_TIMEOUT_MS: '100', PG_STATEMENT_TIMEOUT_MS: '200', PG_LOCK_TIMEOUT_MS: '300', })).toEqual({ max: 4, connectionTimeoutMs: 100, statementTimeoutMs: 200, lockTimeoutMs: 300 });
    expect(loadPoolConfig({ PG_POOL_MAX: '' })).toEqual(DEFAULT_POOL_CONFIG);
    for (const bad of ['0', '-1', '1.5', 'abc']) expect(() => loadPoolConfig({ PG_LOCK_TIMEOUT_MS: bad })).toThrow('PG_LOCK_TIMEOUT_MS');
  });

  it('answers 503 when no pool client, the lock or the statement is available in time', () => {
    const lock = Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });
    const statement = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    for (const error of [new Error('timeout exceeded when trying to connect'), lock, statement]) {
      expect(errorReply(error)).toEqual({ status: 503, body: { error: 'cloud-unavailable' } });
    }
    expect(errorReply(new Error('boom'))).toBeNull();
  });

  it('describeError keeps class, code and message and drops everything else', () => {
    const error = Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03', detail: 'a@example.com' });
    expect(describeError(error)).toBe('Error [55P03]: canceling statement due to lock timeout');
    expect(describeError('a@example.com')).toBe('non-error value thrown');
  });
});
