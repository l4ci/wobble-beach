import { randomUUID } from 'node:crypto';
export interface Account { accountId: string; isAdmin: boolean }
export interface LoginGrant { hash: string; email: string; accountId: string | null; expiresAt: number }
export interface SessionInput { hash: string; csrfHash: string; now: number; idleMs: number; absoluteMs: number }
export interface AuthSession extends Account { csrfHash: string }
export interface AuthStore {
  issue(grant: LoginGrant, now: number): Promise<void>;
  accountByEmail(email: string): Promise<Account | null>;
  redeem(hash: string, session: SessionInput, replacedHash?: string): Promise<Account | null>;
  session(hash: string, now: number, idleMs: number): Promise<AuthSession | null>;
  revoke(hash: string): Promise<void>;
  setRole(accountId: string, isAdmin: boolean): Promise<boolean>;
}
export function memoryAuthStore(): AuthStore {
  const accounts = new Map<string, Account>();
  const grants = new Map<string, LoginGrant>();
  const sessions = new Map<string, { accountId: string; csrfHash: string; idleAt: number; absoluteAt: number }>();
  const cleanup = (now: number) => {
    for (const [k, g] of grants) if (g.expiresAt <= now) grants.delete(k);
    for (const [k, s] of sessions) if (s.idleAt <= now || s.absoluteAt <= now) sessions.delete(k);
  };
  return {
    async accountByEmail(email) { const account = accounts.get(email); return account ? { ...account } : null; },
    async issue(g, now) { cleanup(now); grants.set(g.hash, { ...g }); },
    async redeem(hash, s, replaced) {
      cleanup(s.now); const grant = grants.get(hash); if (!grant) return null;
      grants.delete(hash);
      let account = accounts.get(grant.email);
      if (grant.accountId && account?.accountId !== grant.accountId) return null;
      if (!account) { account = { accountId: randomUUID(), isAdmin: false }; accounts.set(grant.email, account); }
      if (replaced) sessions.delete(replaced);
      sessions.set(s.hash, { accountId: account.accountId, csrfHash: s.csrfHash, idleAt: s.now + s.idleMs, absoluteAt: s.now + s.absoluteMs });
      return { ...account };
    },
    async session(hash, now, idleMs) {
      cleanup(now); const s = sessions.get(hash); if (!s) return null;
      const a = [...accounts.values()].find(a => a.accountId === s.accountId); if (!a) return null;
      s.idleAt = Math.min(now + idleMs, s.absoluteAt); return { ...a, csrfHash: s.csrfHash };
    },
    async revoke(hash) { sessions.delete(hash); },
    async setRole(id, isAdmin) {
      const a = [...accounts.values()].find(a => a.accountId === id); if (!a) return false;
      if (a.isAdmin !== isAdmin) { a.isAdmin = isAdmin; for (const [k, s] of sessions) if (s.accountId === id) sessions.delete(k); }
      return true;
    },
  };
}
