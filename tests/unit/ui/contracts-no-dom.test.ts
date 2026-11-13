import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CONTRACTS = ['context', 'contracts/online', 'contracts/account', 'contracts/admin', 'contracts/replay', 'contracts/inventory'];

describe('UI contract modules', () => {
  it('have no DOM globals in this Node environment', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof matchMedia).toBe('undefined');
  });

  it.each(CONTRACTS)('%s imports without a DOM and exports no runtime values', async name => {
    const mod = await import(`../../../src/ui/${name}`);
    expect(Object.keys(mod)).toEqual([]);
  });

  it.each(CONTRACTS)('%s has only type imports', name => {
    const src = readFileSync(new URL(`../../../src/ui/${name}.ts`, import.meta.url), 'utf8');
    const runtimeImports = src.split('\n').filter(l => /^import\s/.test(l) && !/^import type\s/.test(l));
    expect(runtimeImports).toEqual([]);
  });
});
