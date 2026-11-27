import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 4;
export const caseDecls = [
  kase('chips-basic', 'normal', 'selected', 'native-disabled', 'keyboard'),
  kase('chips-locked', 'locked', 'selected'),
  kase('chips-colors', 'color', 'random', 'native-disabled'),
  kase('controls-compact', 'buttons', 'chips', 'tabs', 'switch', 'help-button', 'close-x', 'range-number', 'swatches', 'long-label', 'select', 'select-focus', 'select-long', 'select-320'),
  kase('toggle-switch', 'off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'),
  kase('dropdown', 'closed', 'open', 'selected', 'disabled', 'long-list', 'long-label', 'with-icons', 'with-icons-open'),
  kase('tab-row', 'first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs'),
  kase('chip-row', 'first-active', 'second-active', 'scrolling', 'keyboard', 'narrow-320'),
  kase('help-tip', 'closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'),
  kase('help-tip-upward', 'upward')
];
export const decl = caseDeclaration(caseDecls);
