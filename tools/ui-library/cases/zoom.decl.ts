import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 21;
export const caseDecls = [
  kase('settings-zoom', 'entry', 'stored', 'disabled'),
  kase('zoom-bar', 'default', 'lower-end'),
  kase('control-bar', 'replay', 'zoom'),
];
export const decl = caseDeclaration(caseDecls);

const Z = 'src/ui/screens/zoom-bar.ts';
const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
/** In-game zoom-out (#1559): the Settings entry, the zoom bar and the bottom bar it shares with the replay viewer. */
export const obligations: readonly Obligation[] = [
  at('src/ui/components/control-bar.ts', 'ui-module', 'shared bottom control bar', ['replay', 'zoom'], ['control-bar']),
  at(Z, 'ui-module', 'screen module', ['default'], ['zoom-bar']),
  at(Z, 'screen:m-zoom', 'zoom bar', ['default', 'lower-end'], ['zoom-bar']),
  at(Z, 'control:input#zoom-slider', 'zoom slider', ['default', 'lower-end'], ['zoom-bar']),
  at(Z, 'control:button#zoom-cancel', 'button', ['default'], ['zoom-bar']),
  at(Z, 'control:button#zoom-save', 'primary button', ['default'], ['zoom-bar']),
  at('src/ui/screens/settings.ts', 'control:button#settings-zoom', 'button', ['entry', 'stored', 'disabled'], ['settings-zoom']),
];
