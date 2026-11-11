import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendDeletionIntent, initializeDeletionJournal, readDeletionJournal } from '../src/deletion-journal';

const dirs: string[] = [];
const intent = { accountId: '11111111-1111-4111-8111-111111111111', deviceHashes: ['a'.repeat(64)] };
async function fixture(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), `wobble-journal-${process.env.ROTA_DB_SUFFIX ?? 'w2'}-`)); dirs.push(dir); return join(dir, 'journal.jsonl'); }
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

describe('223 external deletion journal', () => {
  it('requires explicit initialization and never recreates a missing journal', async () => {
    const path = await fixture();
    await expect(readDeletionJournal(path)).rejects.toThrow();
    await expect(appendDeletionIntent(path, intent)).rejects.toThrow();
    await expect(stat(path)).rejects.toThrow();
    await initializeDeletionJournal(path);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readDeletionJournal(path)).toEqual([]);
    await expect(initializeDeletionJournal(path)).rejects.toThrow();
  });
  it('durably preserves only account identity and detached hashes across reopen and concurrent appends', async () => {
    const path = await fixture(); await initializeDeletionJournal(path);
    await Promise.all(Array.from({ length: 12 }, (_, i) => appendDeletionIntent(path, {
      accountId: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`, deviceHashes: ['b'.repeat(64), 'a'.repeat(64), 'a'.repeat(64)],
    })));
    const rows = await readDeletionJournal(path);
    expect(rows).toHaveLength(12);
    expect(rows.every(row => JSON.stringify(Object.keys(row).sort()) === '["accountId","deviceHashes"]')).toBe(true);
    expect(rows.every(row => row.deviceHashes.join(',') === ['a'.repeat(64), 'b'.repeat(64)].join(','))).toBe(true);
    await appendDeletionIntent(path, rows[0]!);
    expect(await readDeletionJournal(path)).toHaveLength(12);
  });
  it('refuses partial/corrupt intent without discarding any prior deletion', async () => {
    const path = await fixture(); await initializeDeletionJournal(path); await appendDeletionIntent(path, intent);
    const complete = await readFile(path, 'utf8');
    await writeFile(path, complete + '{"accountId":');
    await expect(readDeletionJournal(path)).rejects.toThrow();
    await expect(appendDeletionIntent(path, intent)).rejects.toThrow();
    expect(await readFile(path, 'utf8')).toBe(complete + '{"accountId":');
  });
  it('does not write email/save payloads, malformed hashes, or through substituted symlinks', async () => {
    const path = await fixture(); await initializeDeletionJournal(path);
    const before = await readFile(path, 'utf8');
    const extraPersonalData = { ...intent, email: 'private@example.test' };
    await expect(appendDeletionIntent(path, extraPersonalData)).rejects.toThrow();
    await expect(appendDeletionIntent(path, { ...intent, deviceHashes: ['raw-secret'] })).rejects.toThrow();
    expect(await readFile(path, 'utf8')).toBe(before);
    const link = path + '.link'; await symlink(path, link);
    await expect(readDeletionJournal(link)).rejects.toThrow();
    await expect(appendDeletionIntent(link, intent)).rejects.toThrow();
  });
});
