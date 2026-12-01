import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sharedAliases } from '../../turn-local/aliases.mjs';

const root = resolve(__dirname, '../../..');
const pkg = JSON.parse(readFileSync(resolve(root, 'packages/shared/package.json'), 'utf8')) as {
  exports: Record<string, string>;
};

describe('turn-local esbuild aliases', () => {
  it('cover every @wobble/shared export and point at existing files', () => {
    const aliases = sharedAliases(root);
    for (const key of Object.keys(pkg.exports)) {
      const name = key === '.' ? '@wobble/shared' : `@wobble/shared/${key.slice(2)}`;
      const hit = aliases.find((a) => a.startsWith(`--alias:${name}=`));
      expect(hit, `${name} has no alias`).toBeDefined();
      expect(existsSync(hit!.slice(hit!.indexOf('=') + 1))).toBe(true);
    }
    expect(aliases).toHaveLength(Object.keys(pkg.exports).length);
  });

  it('run.sh derives its aliases from the helper instead of a hand-kept list', () => {
    const script = readFileSync(resolve(root, 'tests/turn-local/run.sh'), 'utf8');
    expect(script).not.toMatch(/--alias:@wobble\/shared/);
    expect(script).toContain('aliases.mjs');
  });
});
