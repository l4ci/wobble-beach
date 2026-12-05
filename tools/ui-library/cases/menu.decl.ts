import { BINDING_STATES } from '../obligations.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 18;
export const caseDecls = [
  kase('settings-input-bindings', ...BINDING_STATES),
  kase('settings-default', 'default', 'tab-input', 'tab-display', 'tab-sound', 'purist-help', 'show-owned', 'show-owned-help', 'tab-input-bindings'),
  kase('settings-tilt-permission', 'tilt-permission'),
  kase('settings-paused-participants', 'paused-participants'),
  kase('settings-admin', 'admin'),
  kase('settings-eight-languages', 'eight-languages'),
  kase('settings-locale-review', 'locale-review'),
  kase('settings-purist', 'purist')
];
export const decl = caseDeclaration(caseDecls);
