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

const ROOT_KEY = 'ACCOUNT_STORE_KEY';
/** True when the file imports the root key by name. An import has to spell the name, so only a text that holds it is parsed (#2988). */
const importsRootKey = (path: string, text: string): boolean => text.includes(ROOT_KEY)
  && ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true).statements.some(statement => ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
    && ts.isNamedImports(statement.importClause.namedBindings) && statement.importClause.namedBindings.elements.some(binding => (binding.propertyName ?? binding.name).text === ROOT_KEY));

/** Storage transitions are private: callers must use the repository's locking and scope fence. */
describe('account storage ownership', () => {
  it('exports no root operations that can bypass the account repository', () => {
    expect(Object.entries(root).filter(([, value]) => typeof value === 'function').map(([name]) => name)).toEqual([]);
  });
  it('keeps the persisted root key inside its owner and the storage-event listener', () => {
    const consumers = sources(src).filter(path => importsRootKey(path, readFileSync(path, 'utf8'))).map(path => relative(src, path)).sort();
    expect(consumers).toEqual(['app/tabs.ts', 'storage/account-repository.ts']);
  });
  it('finds a forbidden import, also a renamed one or one over several lines, and no mere mention', () => {
    const finds = (text: string) => importsRootKey('ui/forbidden.ts', text);
    expect(finds(`import { ${ROOT_KEY} } from '../storage/account-root';`)).toBe(true);
    expect(finds(`import { ${ROOT_KEY} as key } from '../storage/account-root';`)).toBe(true);
    expect(finds(`import { t } from '../i18n';\nimport {\n  other,\n  ${ROOT_KEY},\n} from '../storage/account-root';`)).toBe(true);
    expect(finds(`// ${ROOT_KEY} stays private\nimport { other as ${ROOT_KEY} } from './other';`)).toBe(false);
  });
});
