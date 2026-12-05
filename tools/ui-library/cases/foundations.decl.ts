import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at, members, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 3;
export const caseDecls = [
  kase('foundation-headings', 'page-title', 'display-head', 'section-label', 'credits-live'),
  kase('foundation-text', 'row-label', 'body-paragraph'),
  kase('foundation-links', 'external-anchor', 'keyboard-focus'),
  kase('foundation-buttons', 'primary', 'chip', 'native-disabled', 'aria-disabled'),
  kase('foundation-tabs', 'tab-on', 'tab-off'),
  kase('foundation-icons', 'settings-cog', 'inherited-ink-dark', 'named-mark'),
  kase('foundation-mode-icons', 'bot', 'bots', '2p', 'tournament', 'online', 'ranked', 'career', 'weekly', 'custom'),
  kase('foundation-fields', 'text-field', 'range-field', 'disabled-field'),
  kase('foundation-range-number', 'volume', 'tilt', 'locale-en'),
  kase('foundation-selection', 'selected', 'unselected', 'locked-group'),
  kase('foundation-layout', 'row', 'actions-bar', 'wrapping-row'),
  kase('foundation-motion', 'animated', 'reduced-motion')
];
export const decl = caseDeclaration(caseDecls);

const MODE_ICON_NAMES = ['bot', 'bots', '2p', 'tournament', 'online', 'ranked', 'career', 'weekly', 'custom'] as const;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['mode-icons', 'foundation-mode-icons', 'bot'], ['range-number', 'foundation-range-number', 'volume']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  ...same(`${C}mode-icons.ts`, 'ModeIconId', MODE_ICON_NAMES, 'mode icon', 'foundation-mode-icons'),
  ...members(`${C}mode-icons.ts`, ['registry:MODE_ICON_PATHS.*'], MODE_ICON_NAMES, 'mode icon path', 'foundation-mode-icons'),
  at(`${C}range-number.ts`, 'control:create:input@mountRangeNumber', 'range and number fields', ['volume', 'tilt', 'locale-en'], ['foundation-range-number']),
];
