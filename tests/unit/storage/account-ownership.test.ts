import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import * as root from '../../../src/storage/account-root';

const src = join(process.cwd(), 'src');
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : path.endsWith('.ts') ? [path] : [];
});

/** Storage transitions are private: callers must use the repository's locking and scope fence. */
describe('account storage ownership', () => {
  it('exports no root operations that can bypass the account repository', () => {
    expect(Object.entries(root).filter(([, value]) => typeof value === 'function').map(([name]) => name)).toEqual([]);
  });
  it('keeps the persisted root key inside its owner and the storage-event listener', () => {
    const consumers = sources(src).filter(path => {
      const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
      return file.statements.some(statement => ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
        && ts.isNamedImports(statement.importClause.namedBindings) && statement.importClause.namedBindings.elements.some(binding => (binding.propertyName ?? binding.name).text === 'ACCOUNT_STORE_KEY'));
    }).map(path => relative(src, path)).sort();
    expect(consumers).toEqual(['app/tabs.ts', 'storage/account-repository.ts']);
  });
});
