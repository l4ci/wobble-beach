import { caseDeclaration, kase } from '../case-declaration.ts';
import { ACHIEVEMENTS, BALLS, COLORS, COUNTRIES, DEVICES, HAIR_TINTS, ITEMS } from '../obligations.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 6;
export const caseDecls = [
  kase('registry-colors', ...COLORS),
  kase('registry-balls', ...BALLS),
  kase('registry-items', ...ITEMS, 'computed-producers', 'hair-tint:base', ...HAIR_TINTS.map(t => `hair-tint:${t}`)),
  kase('registry-countries', ...COUNTRIES),
  kase('registry-achievements', ...ACHIEVEMENTS),
  kase('registry-devices', ...DEVICES)
];
export const decl = caseDeclaration(caseDecls);
