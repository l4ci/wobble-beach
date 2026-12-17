import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 34;
export const caseDecls = [
  kase('qr-code', 'short-link', 'long-link'),
];
export const decl = caseDeclaration(caseDecls);

const FILE = 'src/ui/components/';
const at = (file: string, id: string, family: string): Obligation => ({ key: `${FILE}${file}#${id}`, family, states: ['short-link', 'long-link'], cases: ['qr-code'] });
/** The QR code of a room link or an invite link (#2586); the encoder and the drawing are modules without a control. */
export const obligations: readonly Obligation[] = [
  at('qr-code.ts', 'ui-module', 'QR code host'),
  at('qr-svg.ts', 'ui-module', 'QR code drawing'),
  at('qr-encode.ts', 'ui-module', 'QR code encoder'),
];
