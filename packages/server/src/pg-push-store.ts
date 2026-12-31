import type pg from 'pg';
import { PUSH_DEFAULTS, defaultPushSettings } from '@wobble/shared';
import { PUSH_SUBSCRIPTIONS_MAX, readSwitches, type PushRow, type PushStore } from './push-store';

interface Row { account_id: string; session_hash: string; endpoint: string; p256dh: string; auth: string; enabled: boolean; types: Record<string, unknown>; quiet: boolean; time_zone: string; lang: string; created_at: string; used_at: string }
const read = (r: Row): PushRow => ({
  accountId: r.account_id, sessionHash: r.session_hash, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, lang: r.lang, timeZone: r.time_zone,
  settings: { enabled: r.enabled, types: readSwitches(r.types), quiet: r.quiet }, createdAt: Number(r.created_at), usedAt: Number(r.used_at),
});

/** $8 to $10 are the sent settings, or null to keep the stored ones of the same account ($11 to $13 are the defaults). */
const SAVE = `INSERT INTO push_subscriptions AS s (endpoint, account_id, session_hash, p256dh, auth, lang, time_zone, enabled, types, quiet, created_at, used_at)
  VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::boolean, $11::boolean), COALESCE($9::jsonb, $12::jsonb), COALESCE($10::boolean, $13::boolean), $14, $14)
  ON CONFLICT (endpoint) DO UPDATE SET account_id = excluded.account_id, session_hash = excluded.session_hash, p256dh = excluded.p256dh,
    auth = excluded.auth, lang = excluded.lang, time_zone = excluded.time_zone, used_at = excluded.used_at,
    enabled = COALESCE($8::boolean, CASE WHEN s.account_id = excluded.account_id THEN s.enabled ELSE excluded.enabled END),
    types = COALESCE($9::jsonb, CASE WHEN s.account_id = excluded.account_id THEN s.types ELSE excluded.types END),
    quiet = COALESCE($10::boolean, CASE WHEN s.account_id = excluded.account_id THEN s.quiet ELSE excluded.quiet END),
    created_at = CASE WHEN s.account_id = excluded.account_id THEN s.created_at ELSE excluded.created_at END
  RETURNING *`;

export function pgPushStore(pool: pg.Pool): PushStore {
  const run = async (sql: string, values: unknown[]): Promise<void> => { await pool.query(sql, values); };
  return {
    async save(accountId, sessionHash, { endpoint, p256dh, auth, lang, timeZone, settings }, now) {
      const d = defaultPushSettings();
      let row: Row;
      try {
        row = (await pool.query<Row>(SAVE, [endpoint, accountId, sessionHash, p256dh, auth, lang, timeZone,
          settings?.enabled ?? null, settings ? JSON.stringify(settings.types) : null, settings?.quiet ?? null,
          d.enabled, JSON.stringify(d.types), d.quiet, now])).rows[0]!;
      } catch (e) {
        if ((e as { code?: string }).code === '23503') return 'no-account';
        throw e;
      }
      await run(`DELETE FROM push_subscriptions WHERE endpoint IN (SELECT endpoint FROM push_subscriptions
        WHERE account_id = $1 AND endpoint <> $2 ORDER BY used_at DESC, endpoint OFFSET $3)`, [accountId, endpoint, PUSH_SUBSCRIPTIONS_MAX - 1]);
      return read(row).settings;
    },
    async list(accountId) { return (await pool.query<Row>('SELECT * FROM push_subscriptions WHERE account_id = $1', [accountId])).rows.map(read); },
    remove: (accountId, endpoint, sessionHash) => run('DELETE FROM push_subscriptions WHERE account_id = $1 AND endpoint = $2 AND ($3::text IS NULL OR session_hash = $3)', [accountId, endpoint, sessionHash ?? null]),
    async replaceSession(from, accountId, to) {
      await run('UPDATE push_subscriptions SET session_hash = $3 WHERE session_hash = $1 AND account_id = $2', [from, accountId, to]);
      await run('DELETE FROM push_subscriptions WHERE session_hash = $1 AND account_id <> $2', [from, accountId]);
    },
    async invitable(accounts) {
      if (!accounts.length) return new Set<string>();
      const found = await pool.query<{ account_id: string }>(
        `SELECT DISTINCT account_id FROM push_subscriptions WHERE account_id = ANY($1::uuid[]) AND enabled AND coalesce((types->>'invite')::boolean, $2)`, [accounts, PUSH_DEFAULTS.invite]);
      return new Set(found.rows.map(r => r.account_id));
    },
    removeBySession: sessionHash => run('DELETE FROM push_subscriptions WHERE session_hash = $1', [sessionHash]),
    removeOtherSessions: (accountId, keptSession) => run('DELETE FROM push_subscriptions WHERE account_id = $1 AND session_hash <> $2', [accountId, keptSession]),
    drop: endpoint => run('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]),
    touch: (endpoint, now) => run('UPDATE push_subscriptions SET used_at = $2 WHERE endpoint = $1', [endpoint, now]),
    deleteAllForAccount: accountId => run('DELETE FROM push_subscriptions WHERE account_id = $1', [accountId]),
  };
}
