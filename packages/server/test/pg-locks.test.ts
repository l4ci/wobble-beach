import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LockOrderError, enterStep, releaseStep, resetLockOrder } from '../src/pg-locks';
import { isLockConflict } from '../src/store-faults';

describe('lock order check', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('lets a transaction take the steps in the global order', () => {
    const tx = {};
    enterStep(tx, 'own-account', ['a']);
    enterStep(tx, 'seat-accounts', ['a', 'b']);
    enterStep(tx, 'ticket', ['t']);
    enterStep(tx, 'ending-counts', ['a', 'b']);
    enterStep(tx, 'ratings', ['a', 'b']);
    enterStep(tx, 'balances', ['a/p']);
    enterStep(tx, 'progress', ['a/p']);
    expect(() => enterStep(tx, 'quest-state', ['a/p'])).not.toThrow();
  });

  it('refuses a new lock of an earlier step once a later step is held', () => {
    const tx = {};
    enterStep(tx, 'own-account', ['a']);
    enterStep(tx, 'ticket', ['t']);
    expect(() => enterStep(tx, 'seat-accounts', ['b'])).toThrow(LockOrderError);
    expect(() => enterStep(tx, 'seat-accounts', ['b'])).toThrow('seat-accounts after ticket');
  });

  it('lets a transaction take again rows of an earlier step it already holds', () => {
    // The settlement's quest credit and career booking take the seats' balance rows again after step 7.
    const tx = {};
    enterStep(tx, 'balances', ['a/p', 'b/q']);
    enterStep(tx, 'progress', ['a/p']);
    expect(() => enterStep(tx, 'balances', ['b/q'])).not.toThrow();
    expect(() => enterStep(tx, 'balances', ['c/r'])).toThrow(LockOrderError);
  });

  it('lowers the bar again when a step is given back', () => {
    // lockTicket: ROLLBACK TO SAVEPOINT gives the ticket back and locks a newly bound seat's account first.
    const tx = {};
    enterStep(tx, 'seat-accounts', ['a']);
    enterStep(tx, 'ticket', ['t']);
    releaseStep(tx, 'ticket');
    expect(() => enterStep(tx, 'seat-accounts', ['b'])).not.toThrow();
    expect(() => enterStep(tx, 'ticket', ['t'])).not.toThrow();
  });

  it('starts every transaction with no step held', () => {
    const tx = {};
    enterStep(tx, 'quest-state', ['a/p']);
    resetLockOrder(tx);
    expect(() => enterStep(tx, 'own-account', ['a'])).not.toThrow();
  });

  it('keeps the transactions of two clients apart', () => {
    const one = {}, two = {};
    enterStep(one, 'quest-state', ['a/p']);
    expect(() => enterStep(two, 'own-account', ['a'])).not.toThrow();
  });

  it('fails the whole transaction like the deadlock it risks', () => {
    // A savepoint (bookSettled, creditQuests, creditProgress) rethrows only lock conflicts; anything else it swallows.
    expect(isLockConflict(new LockOrderError('x'))).toBe(true);
  });

  it('logs instead of throwing in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tx = {};
    enterStep(tx, 'ticket', ['t']);
    expect(() => enterStep(tx, 'own-account', ['a'])).not.toThrow();
    expect(log).toHaveBeenCalledWith('lock order violation: own-account after ticket');
  });
});

/** Tables whose row locks have a step in `LOCK_ORDER`. */
const ORDERED = 'accounts|match_tickets|tournament_brackets|referrals|ratings|ledger_balances|achievement_progress|quest_state';
const LOCK = /\bFOR (?:NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b|\bLOCK TABLE\b/;
const TABLE = new RegExp(`\\b(?:FROM|TABLE)\\s+(?:${ORDERED})\\b`);
/**
 * The account domain's own order (account → device → session: login, role change, logout, deletion): its transactions lock an
 * account row FOR UPDATE and take no later step of `LOCK_ORDER`.
 */
const ACCOUNT_DOMAIN = new Set(['pg-auth-store.ts', 'pg-deletion-store.ts']);

describe('raw lock statements', () => {
  it('lock the rows of an ordered table only through pg-locks', () => {
    const dir = join(__dirname, '../src');
    const raw: string[] = [];
    for (const f of readdirSync(dir).filter(f => f.endsWith('.ts') && f !== 'pg-locks.ts' && !ACCOUNT_DOMAIN.has(f))) {
      readFileSync(join(dir, f), 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(?:\*|\/\/|\/\*)/.test(line)) return;
        if (LOCK.test(line) && TABLE.test(line)) raw.push(`${f}:${i + 1}`);
      });
    }
    expect(raw).toEqual([]);
  });
});
