import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';

/** The test default secret hash: SHA-256 hex, as production stores it. */
export const testHash = (secret: string): string => createHash('sha256').update(secret).digest('hex');

/**
 * The one way a test builds the server app: `buildApp` with test defaults for the required members (a fresh memory
 * store, the SHA-256 hex hash, 32 random bytes as hex for a new secret). Every member a test passes wins.
 */
export function testApp(deps: Partial<AppDeps> = {}): Promise<FastifyInstance> {
  return buildApp({ hashSecret: testHash, newSecret: () => randomBytes(32).toString('hex'), ...deps, store: deps.store ?? memoryStore() });
}
