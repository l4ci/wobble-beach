import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

it('keeps the PostgreSQL account transaction dependencies acyclic', () => {
  const root = resolve('src');
  const visited = new Set<string>();
  const cycles: string[][] = [];
  function visit(file: string, ancestors: string[]): void {
    if (ancestors.includes(file)) {
      cycles.push([...ancestors.slice(ancestors.indexOf(file)), file].map(p => p.slice(root.length + 1)));
      return;
    }
    if (visited.has(file)) return;
    visited.add(file);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith('.')) visit(resolve(dirname(file), `${specifier}.ts`), [...ancestors, file]);
    }
  }
  for (const name of ['pg-account-saves', 'pg-replay-store', 'pg-board-entry-store', 'pg-deletion-store', 'pg-auth-store']) visit(resolve(root, `${name}.ts`), []);
  expect(cycles).toEqual([]);
});
