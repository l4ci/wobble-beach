import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const property = (object: ts.ObjectLiteralExpression, name: string) =>
  object.properties.find((node): node is ts.PropertyAssignment =>
    ts.isPropertyAssignment(node) && node.name.getText() === name)?.initializer;

describe('one-shot Vite servers', () => {
  it.each(['tests/assets', 'tests/visual', 'scripts'])('%s disables filesystem watching in every helper', directory => {
    const offenders: string[] = [];
    let servers = 0;
    for (const name of readdirSync(directory).filter(name => /\.(mjs|ts)$/.test(name))) {
      const path = join(directory, name);
      const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
      // Exclude the unrelated node:http createServer in the visual static server.
      if (!source.statements.some(node => ts.isImportDeclaration(node)
        && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === 'vite')) continue;
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && node.expression.getText() === 'createServer') {
          servers++;
          const options = node.arguments[0];
          const server = options && ts.isObjectLiteralExpression(options) ? property(options, 'server') : undefined;
          const watch = server && ts.isObjectLiteralExpression(server) ? property(server, 'watch') : undefined;
          if (watch?.kind !== ts.SyntaxKind.NullKeyword) offenders.push(path);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(servers).toBeGreaterThan(0);
    expect(offenders, 'Vite helpers must set server.watch: null to avoid watching slot worktrees').toEqual([]);
  });

  it.each([
    ['automated catalog', '1', null],
    ['interactive catalog', undefined, undefined],
  ] as const)('%s keeps the appropriate watcher policy', async (_mode, testMode, watch) => {
    vi.stubEnv('UI_LIBRARY_TEST', testMode);
    const { default: config } = await import('../../../tools/ui-library/vite.config');
    expect(config.server?.watch).toBe(watch);
  });
});
