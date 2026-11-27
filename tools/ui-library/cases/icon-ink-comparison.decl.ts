import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 8;
export const caseDecls = [
  kase('icon-ink-comparison', 'selected-chip-a', 'selected-chip-b', 'selected-chip-c', 'control-hint-a', 'control-hint-b', 'control-hint-c', 'night-panel-a', 'night-panel-b', 'night-panel-c')
];
export const decl = caseDeclaration(caseDecls);
