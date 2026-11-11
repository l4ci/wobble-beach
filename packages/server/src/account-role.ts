import { createPool, migrate } from './db';
import { pgAuthStore } from './pg-auth-store';
const [accountId,role] = process.argv.slice(2);
if (!accountId || !/^[0-9a-f-]{36}$/i.test(accountId) || !role || !['admin','player'].includes(role)) throw new Error('Usage: pnpm -F @wobble/server account:role <account UUID> admin|player');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool=createPool(process.env.DATABASE_URL);
try { await migrate(pool); if (!await pgAuthStore(pool).setRole(accountId,role==='admin')) throw new Error('Account not found');
  console.log('Role updated; changed privileges revoke all existing sessions. Sign in again.');
} finally { await pool.end(); }
