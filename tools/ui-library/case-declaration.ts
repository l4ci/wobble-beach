import type { CaseDecl } from './types';

export const kase = (id: string, ...states: string[]): CaseDecl => ({ id, states });

/** Browser examples consume the same id and states that the Node checker reads. */
export function caseDeclaration(entries: readonly CaseDecl[]): (id: string) => CaseDecl {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  if (byId.size !== entries.length) throw new Error('Duplicate case declaration');
  return id => {
    const entry = byId.get(id);
    if (!entry) throw new Error(`Undeclared UI-library case: ${id}`);
    return entry;
  };
}
