import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryVisitStore } from '../src/visit-store';
import { loadAuthPolicy } from '../src/auth-config';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
/** The token a changing request of a signed-in account sends with `x-csrf-token`. */
export const CSRF = 'admin-fixture-csrf';
/** An app on memory stores with a settable server clock; `signIn` activates the account at the current time. */
export async function adminFixture(start: number, extra: Partial<AppDeps> = {}) {
  let time = start;
  const { store, auth } = memoryWorld(() => time), visits = memoryVisitStore();
  const app = await testApp({
    store, newSecret: () => 'unused', cloudReady: () => true, visits: { store: visits }, now: () => time, ...extra,
    auth: { store: auth, policy: loadAuthPolicy({ AUTH_SESSION_PER_IP: '100', AUTH_SESSION_PER_SESSION: '100' }) },
  });
  async function signIn(email: string, admin = false) {
    const secret = email + ':session';
    const redeem = async (accountId: string | null) => {
      await auth.issue({ hash: email, email, accountId, expiresAt: time + 1000, requestHash: 'r' }, time);
      return (await auth.redeem(email, { hash: hash(secret), csrfHash: hash(CSRF), now: time, idleMs: 60_000, absoluteMs: 60_000, requestHash: 'r' }))!;
    };
    const account = await redeem(null);
    if (admin) { await auth.setRole(account.accountId, true); await redeem(account.accountId); }
    return { accountId: account.accountId, cookie: `wobble_session=${secret}`, sessionHash: hash(secret) };
  }
  return { app, store, auth, visits, signIn, at: (n: number) => { time = n; } };
}
