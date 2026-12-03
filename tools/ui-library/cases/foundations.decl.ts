import { caseDeclaration, kase } from '../case-declaration.ts';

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
