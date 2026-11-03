import { constants } from 'node:fs';
import { open, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

/** Deliberately contains neither an email address nor game data. */
export interface DeletionIntent { accountId: string; deviceHashes: string[] }
const HEADER = '{"format":"wobble-deletions","version":1}\n';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const tails = new Map<string, Promise<unknown>>();

function intentOf(value: unknown): DeletionIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid deletion intent');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).sort().join(',') !== 'accountId,deviceHashes' || typeof row.accountId !== 'string' || !UUID.test(row.accountId)
    || !Array.isArray(row.deviceHashes) || !row.deviceHashes.every(hash => typeof hash === 'string' && HASH.test(hash))) throw new Error('Invalid deletion intent');
  return { accountId: row.accountId, deviceHashes: [...new Set(row.deviceHashes as string[])].sort() };
}
function parse(text: string): DeletionIntent[] {
  if (!text.startsWith(HEADER) || !text.endsWith('\n')) throw new Error('Deletion journal is incomplete or invalid; cloud must remain closed');
  const lines = text.slice(HEADER.length).split('\n'); lines.pop();
  return lines.map(line => intentOf(JSON.parse(line) as unknown));
}
async function serial<T>(path: string, run: () => Promise<T>): Promise<T> {
  const key = resolve(path), prior = tails.get(key) ?? Promise.resolve();
  const next = prior.catch(() => {}).then(run); tails.set(key, next);
  try { return await next; } finally { if (tails.get(key) === next) tails.delete(key); }
}

/** Explicit one-time operator action. Never replaces an existing, empty or corrupt journal. */
export async function initializeDeletionJournal(path: string): Promise<void> {
  await serial(path, async () => {
    const directory = dirname(resolve(path));
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await file.writeFile(HEADER, 'utf8'); await file.sync(); } finally { await file.close(); }
    const parent = await open(directory, constants.O_RDONLY);
    try { await parent.sync(); } finally { await parent.close(); }
  });
}

/** Runtime reads never create a journal. Missing, unreadable or partial files fail closed. */
export async function readDeletionJournal(path: string): Promise<DeletionIntent[]> {
  return serial(path, async () => {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await file.stat()).isFile()) throw new Error('Deletion journal must be a regular file');
      return parse(await file.readFile('utf8'));
    } finally { await file.close(); }
  });
}

/**
 * Resolves only after the entire intent is fsynced. The caller holds the PostgreSQL global
 * journal advisory lock as well as the account/device locks through append and DB purge.
 * The local queue serializes callers in this process; the DB lock serializes replicas.
 * A crash leaving a partial tail prevents startup instead of silently discarding intent.
 */
export async function appendDeletionIntent(path: string, input: DeletionIntent): Promise<void> {
  const intent = intentOf(input);
  await serial(path, async () => {
    // No O_CREAT: an accidentally missing volume is never replaced with an empty journal.
    const file = await open(path, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
    try {
      if (!(await file.stat()).isFile()) throw new Error('Deletion journal must be a regular file');
      const previous = parse(await file.readFile('utf8'));
      // Repeating a fully durable operation is harmless; broader hash coverage gets a new row.
      if (previous.some(row => row.accountId === intent.accountId && intent.deviceHashes.every(hash => row.deviceHashes.includes(hash)))) {
        await file.sync();
        return;
      }
      const bytes = Buffer.from(JSON.stringify(intent) + '\n');
      let written = 0;
      while (written < bytes.length) {
        const result = await file.write(bytes, written, bytes.length - written);
        if (result.bytesWritten === 0) throw new Error('Deletion journal write made no progress');
        written += result.bytesWritten;
      }
      await file.sync();
    } finally { await file.close(); }
  });
}
