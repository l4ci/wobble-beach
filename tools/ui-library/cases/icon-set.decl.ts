import { caseDeclaration, kase } from '../case-declaration.ts';
import { ICON_SHEET_STATES, C, ICON_GLYPH_GROUPS, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 7;
export const caseDecls = [
  kase('icon-set', ...ICON_SHEET_STATES)
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}icon.ts`, 'ui-module', 'shared accessible DOM icon adapter', ICON_SHEET_STATES, ['icon-set']),
  ...Object.entries(ICON_GLYPH_GROUPS).flatMap(([group, names]) => names.map(name => at(`src/render/icons/${group}-registry.ts`, `registry:drawings.${name}`, 'approved icon drawing', [`${group}:${name}`], ['icon-set']))),
];
