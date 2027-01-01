import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at, chip, tip } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 4;
export const caseDecls = [
  kase('chips-basic', 'normal', 'selected', 'native-disabled', 'keyboard'),
  kase('chips-locked', 'locked', 'selected'),
  kase('chips-colors', 'color', 'random', 'native-disabled'),
  kase('device-options', 'unavailable-profile', 'unavailable-match', 'unavailable-tournament', 'available'),
  kase('controls-compact', 'buttons', 'focus', 'chips', 'tabs', 'switch', 'help-button', 'close-x', 'range-number', 'swatches', 'long-label', 'select', 'select-focus', 'select-long', 'select-320'),
  kase('toggle-switch', 'off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'),
  kase('visibility-choice', 'public', 'friends', 'private', 'locked', 'locale-en'),
  kase('dropdown', 'closed', 'open', 'selected', 'disabled', 'long-list', 'long-label', 'with-icons', 'with-icons-open', 'focus'),
  kase('tab-row', 'first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs', 'counts', 'five-icons'),
  kase('chip-row', 'first-active', 'second-active', 'scrolling', 'keyboard', 'narrow-320'),
  kase('help-tip', 'closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'),
  kase('help-tip-upward', 'upward'),
  kase('back-control', 'default', 'hover', 'pressed', 'focus-keyboard', 'focus-pad')
];
export const decl = caseDeclaration(caseDecls);

const tipCase = (member: string, state: string): Obligation => at(tip, `state:TipEvent.${member}`, 'help-tip event', [state], ['help-tip']);
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}device-options.ts`, 'ui-module', 'shared device choices', ['unavailable-profile', 'unavailable-match', 'unavailable-tournament', 'available'], ['device-options']),
  ...([['chips', 'chips-basic', 'normal'], ['color-options', 'chips-colors', 'color'], ['dropdown', 'dropdown', 'closed'], ['help-tip', 'help-tip', 'closed'], ['tab-row', 'tab-row', 'first-active'], ['chip-row', 'chip-row', 'first-active'], ['toggle-switch', 'toggle-switch', 'off'], ['visibility-choice', 'visibility-choice', 'public']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at(chip, 'control:create:button@chips', 'selection chip', ['normal', 'selected', 'native-disabled'], ['chips-basic']),
  at(`${C}toggle-switch.ts`, 'control:create:button@toggleSwitch', 'toggle switch', ['off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'], ['toggle-switch']),
  at(`${C}dropdown.ts`, 'control:create:button@dropdown', 'dropdown', ['closed', 'open', 'selected', 'disabled', 'long-list', 'long-label', 'with-icons', 'with-icons-open'], ['dropdown']),
  // Menu and pad actions act on the open list: the open state shows the list they drive.
  ...(['up', 'down', 'left', 'right', 'confirm', 'back', 'pause'] as const).map(action => at(`${C}dropdown.ts`, `state:DropdownAction.${action}`, 'open-list menu action', ['open'], ['dropdown'])),
  at(`${C}tab-row.ts`, 'control:create:button@tabRow', 'tab', ['first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs', 'counts', 'five-icons'], ['tab-row']),
  at(tip, 'control:create:button@mountHelpTip', 'help-tip', ['closed', 'hover', 'sticky', 'escape'], ['help-tip']),
  tipCase('hover-in', 'hover'),
  tipCase('hover-out', 'closed'),
  tipCase('click', 'sticky'),
  tipCase('outside-click', 'outside-click'),
  tipCase('escape', 'escape'),
  tipCase('key-enter-space', 'keyboard-activate'),
];
