import { readdirSync } from 'node:fs';
import type { CaseDecl, Obligation } from './types';
import { obligations as sourceObligations } from './obligations.ts';

/** Node-only discovery: adding a case or a group requires no central declaration list. */
export async function loadCaseCatalog(directory = new URL('./cases/', import.meta.url)) {
  const groups = await Promise.all(readdirSync(directory).filter(name => name.endsWith('.decl.ts')).map(async name => {
    return await import(new URL(name, directory).href) as { order: number; caseDecls: readonly CaseDecl[]; obligations?: readonly Obligation[] };
  }));
  groups.sort((a, b) => a.order - b.order);
  return {
    caseDecls: groups.flatMap(group => group.caseDecls),
    obligations: [...sourceObligations, ...groups.flatMap(group => group.obligations ?? [])],
  };
}
export async function loadCaseDeclarations(directory?: URL): Promise<CaseDecl[]> {
  return (await loadCaseCatalog(directory)).caseDecls;
}
