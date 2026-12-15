import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const harness = stripComments(readFileSync(fileURLToPath(new URL('../../accounts/match-harness.ts', import.meta.url)), 'utf8'));

/**
 * The accounts match harness reaches the app through the named port `src/app/account-match-test.ts` (#2455), so a
 * refactor of the app core (#2208) changes that port beside the core instead of breaking a test file.
 */
describe('accounts match harness', () => {
  it('neither imports nor names AppCore', () => {
    expect(harness).not.toMatch(/\bAppCore\b|app\/core['"]/);
  });
  it('reads no core member directly (host, profiles, persistence, quests)', () => {
    expect(harness.match(/\b(?:host|profiles|persistence|quests)\b/g) ?? []).toEqual([]);
  });
});
