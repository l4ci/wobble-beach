import { caseDeclaration } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 2;
export const caseDecls = [
  ...['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch'].map(state => ({ id: `weekly-event-${state}`, states: state === 'supported' ? [state, 'difficulty-0', 'difficulty-1', 'difficulty-2'] : [state] }))
];
export const decl = caseDeclaration(caseDecls);
