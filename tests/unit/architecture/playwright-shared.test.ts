import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Playwright loads specs, helpers and configs with its own loader, which ignores the Vite alias from build/checkout.ts.
 * A runtime import of `@wobble/shared` there follows the shared `node_modules` link into whichever checkout it points
 * at (#1224). Such files reach the wire contract by relative path; `import type` is erased and stays allowed.
 */
const ROOTS = ['tests/engines', 'tests/visual', 'tests/accounts', 'tests/ui-library', 'tests/assets', 'tests/support'];
const CONFIGS = ['playwright.config.ts'];

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? (name === '__refs__' || name === '__out__' ? [] : walk(path)) : /\.(ts|mjs|js)$/.test(name) ? [path] : [];
  });

/** Import/export-from statements that load `@wobble/shared` at runtime (not `import type`). */
export const runtimeSharedImports = (text: string): string[] =>
  [...text.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"](@wobble\/shared[^'"]*)['"]|^\s*import\s+['"](@wobble\/shared[^'"]*)['"]/gm)].map(m => m[1] ?? m[2]!);

describe('Playwright-loaded files', () => {
  it('detects runtime imports and ignores type imports', () => {
    expect(runtimeSharedImports("import { a } from '@wobble/shared/protocol';")).toEqual(['@wobble/shared/protocol']);
    expect(runtimeSharedImports("import {\n  a,\n  type B,\n} from '@wobble/shared';")).toEqual(['@wobble/shared']);
    expect(runtimeSharedImports("import type { a } from '@wobble/shared/protocol';\nimport { b } from './x';")).toEqual([]);
  });

  it('do not import @wobble/shared at runtime', () => {
    const files = [...ROOTS.flatMap(walk), ...CONFIGS];
    const offenders = files.filter(f => runtimeSharedImports(readFileSync(f, 'utf8')).length > 0);
    expect(offenders).toEqual([]);
  });
});
