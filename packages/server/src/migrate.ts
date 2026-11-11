import { createPool, migrate, MigrationError } from './db';

// One-off migration step for the deploy script (deploy/migrate.sh). main.ts still migrates at start, which then finds nothing to do.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const pool = createPool(url);
try {
  const applied = await migrate(pool);
  console.log(applied.length ? `migrations applied: ${applied.join(', ')}` : 'no pending migrations');
} catch (e) {
  console.error(e instanceof MigrationError ? `${e.message}\nThe database is unchanged by this file. Fix it and deploy again.` : `migration run failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
