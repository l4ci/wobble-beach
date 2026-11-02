import type pg from 'pg';
import type { Account, AuthStore } from './auth-store';
export function pgAuthStore(pool: pg.Pool): AuthStore {
  return {
    async accountByEmail(email) {
      const r = await pool.query<{ id: string; is_admin: boolean }>('SELECT id,is_admin FROM accounts WHERE email=$1', [email]);
      const a = r.rows[0]; return a ? { accountId: a.id, isAdmin: a.is_admin } : null;
    },
    async issue(g, now) {
      const c = await pool.connect();
      try { await c.query('BEGIN');
        await c.query('DELETE FROM account_login_grants WHERE expires_at <= $1', [now]);
        await c.query('DELETE FROM account_sessions WHERE idle_at <= $1 OR absolute_at <= $1', [now]);
        await c.query('INSERT INTO account_login_grants(token_hash,email,account_id,expires_at) VALUES($1,$2,$3,$4)', [g.hash,g.email,g.accountId,g.expiresAt]);
        await c.query('COMMIT');
      } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
    async redeem(hash, s, replaced) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const r = await c.query<{ email: string; account_id: string | null }>('DELETE FROM account_login_grants WHERE token_hash=$1 AND expires_at>$2 RETURNING email,account_id', [hash,s.now]);
        const g = r.rows[0]; if (!g) { await c.query('ROLLBACK'); return null; }
        // Email lock serializes first-registration grants and future deletion for this identity.
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [g.email]);
        if (!g.account_id) await c.query('INSERT INTO accounts(email) VALUES($1) ON CONFLICT(email) DO NOTHING', [g.email]);
        const a = await c.query<{ id: string; is_admin: boolean }>('SELECT id,is_admin FROM accounts WHERE email=$1 AND ($2::uuid IS NULL OR id=$2) FOR UPDATE', [g.email,g.account_id]);
        const row = a.rows[0]; if (!row) { await c.query('COMMIT'); return null; }
        if (replaced) await c.query('DELETE FROM account_sessions WHERE token_hash=$1', [replaced]);
        await c.query('INSERT INTO account_sessions(token_hash,account_id,csrf_hash,idle_at,absolute_at) VALUES($1,$2,$3,$4,$5)', [s.hash,row.id,s.csrfHash,s.now+s.idleMs,s.now+s.absoluteMs]);
        await c.query('COMMIT'); return { accountId: row.id, isAdmin: row.is_admin };
      } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
    async session(hash, now, idleMs) {
      const r = await pool.query<{ id: string; is_admin: boolean; csrf_hash: string }>(`WITH expired AS (DELETE FROM account_sessions WHERE idle_at <= $2 OR absolute_at <= $2)
        UPDATE account_sessions s SET idle_at=least($2::bigint+$3::bigint,s.absolute_at)
        FROM accounts a WHERE s.token_hash=$1 AND s.idle_at>$2 AND s.absolute_at>$2 AND a.id=s.account_id RETURNING a.id,a.is_admin,s.csrf_hash`, [hash,now,idleMs]);
      const a = r.rows[0]; return a ? { accountId: a.id, isAdmin: a.is_admin, csrfHash: a.csrf_hash } : null;
    },
    async revoke(hash) { await pool.query('DELETE FROM account_sessions WHERE token_hash=$1',[hash]); },
    async setRole(id, isAdmin) {
      const c = await pool.connect();
      try { await c.query('BEGIN');
        const r = await c.query<{ id: string }>('UPDATE accounts SET is_admin=$2,auth_epoch=auth_epoch+1 WHERE id=$1 AND is_admin<>$2 RETURNING id',[id,isAdmin]);
        if (r.rowCount) await c.query('DELETE FROM account_sessions WHERE account_id=$1',[id]);
        const exists = await c.query('SELECT id FROM accounts WHERE id=$1',[id]);
        await c.query('COMMIT'); return !!exists.rowCount;
      } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
  };
}
