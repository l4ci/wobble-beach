import { caseDeclaration, kase } from '../case-declaration.ts';
import { SOUNDS, SEQUENCES } from '../sound-catalog.ts';

export const order = 35;
export const caseDecls = [
  kase('sounds', 'music', 'mixer', ...SEQUENCES.map(s => s.id), ...SOUNDS.map(s => s.code)),
];
export const decl = caseDeclaration(caseDecls);
