import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

const STATES = ['code', 'link', 'no-share'] as const;
/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 135;
export const caseDecls = [kase('invite-row', ...STATES)];
export const decl = caseDeclaration(caseDecls);

/** The invite row of the online rooms and the Invite tab (#3249); its buttons are built from one template, so the module carries them. */
export const obligations: readonly Obligation[] = [
  ...['ui-module', 'control:button.btn'].map(id => ({ key: `src/ui/components/invite-row.ts#${id}`, family: 'invite row: code or link name, Copy, QR code, Share', states: [...STATES], cases: ['invite-row'] })),
];
