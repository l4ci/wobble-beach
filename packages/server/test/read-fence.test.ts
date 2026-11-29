import { expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import type { MemoryRatings } from '../src/rating';
import { readFenceContract } from './read-fence-contract';

readFenceContract('memory', async () => {
  let at = 0;
  const store = memoryStore(() => at), auth = memoryAuthStore(id => store.admin.linkedDevices(id));
  return { store, auth, setTime: n => { at = n; },
    seed: async (accountId, rating, games) => { (store.ratings as typeof store.ratings & MemoryRatings).seed(accountId, { rating, games }, at); } };
});

it('1665 AC-1 no PostgreSQL query restates the read-side fence outside pg-read-fence.ts', async () => {
  const dir = new URL('../src/', import.meta.url), restated: string[] = [];
  const fragment = /NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+(pending_account_deletions|revoked_device_tokens)\b/i;
  for (const file of await readdir(dir, { recursive: true })) {
    if (!file.endsWith('.ts') || file === 'pg-read-fence.ts') continue;
    if (fragment.test(await readFile(new URL(file, dir), 'utf8'))) restated.push(file);
  }
  expect(restated).toEqual([]);
});
