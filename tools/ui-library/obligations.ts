import type { CaseDecl, Obligation } from './types';

const chip = 'src/ui/components/chips.ts', tip = 'src/ui/components/help-tip.ts', credits = 'src/ui/screens/credits.ts';
const tipCase = (member: string, state: string): Obligation => ({ key: `${tip}#state:TipEvent.${member}`, states: [state], cases: ['help-tip'] });

/**
 * Reviewed source -> family occurrence -> state -> case mapping. Everything not listed here is a visible
 * `unmapped-candidate` gap; T3-T6 extend this list, nothing is bulk-excluded.
 */
export const obligations: readonly Obligation[] = [
  { key: `${chip}#control:create:button@chips`, family: 'selection chip', states: ['normal', 'selected', 'native-disabled'], cases: ['chips-basic'] },
  { key: `${chip}#control:create:button@mkChip`, family: 'button chip', states: ['normal'], cases: ['chips-basic'] },
  { key: `${tip}#control:create:button@mountHelpTip`, family: 'help-tip', states: ['closed', 'hover', 'sticky', 'escape'], cases: ['help-tip'] },
  tipCase('hover-in', 'hover'), tipCase('hover-out', 'closed'), tipCase('click', 'sticky'),
  tipCase('outside-click', 'outside-click'), tipCase('escape', 'escape'), tipCase('key-enter-space', 'keyboard-activate'),
  { key: 'src/ui/components/tilt-sensitivity.ts#control:create:input@mountTiltSensitivity', family: 'range field', states: ['tilt-permission'], cases: ['settings-tilt-permission'] },
  { key: 'src/ui/components/app-controls.ts#control:button#settings-button', family: 'icon button', states: ['default'], cases: ['settings-default'] },
  { key: `${credits}#screen:m-credits`, family: 'credits screen', states: ['external-anchor'], cases: ['foundation-links'] },
  { key: `${credits}#control:button#m-credits-back`, family: 'button', states: ['credits-live'], cases: ['foundation-headings'] },
];

/**
 * Node-readable mirror of the browser manifest's cases (case modules import browser-only code).
 * The catalog compares this mirror with the manifest at load and reports any drift as a gap.
 */
export const caseDecls: readonly CaseDecl[] = [
  { id: 'chips-basic', states: ['normal', 'selected', 'native-disabled', 'keyboard'] },
  { id: 'chips-locked', states: ['locked', 'selected'] },
  { id: 'chips-colors', states: ['color', 'random', 'native-disabled'] },
  { id: 'help-tip', states: ['closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'] },
  { id: 'help-tip-upward', states: ['upward'] },
  { id: 'settings-default', states: ['default'] },
  { id: 'settings-tilt-permission', states: ['tilt-permission'] },
  { id: 'settings-paused-participants', states: ['paused-participants'] },
  { id: 'canvas-hud', states: ['settled-score', 'completed-and-unplayed-sets', 'accessibility-description'] },
  { id: 'foundation-headings', states: ['page-title', 'display-head', 'section-label', 'credits-live'] },
  { id: 'foundation-text', states: ['row-label', 'body-paragraph'] },
  { id: 'foundation-links', states: ['external-anchor', 'keyboard-focus'] },
  { id: 'foundation-buttons', states: ['primary', 'chip', 'native-disabled', 'aria-disabled'] },
  { id: 'foundation-tabs', states: ['tab-on', 'tab-off'] },
  { id: 'foundation-icons', states: ['settings-cog', 'emoji-icon'] },
  { id: 'foundation-fields', states: ['text-field', 'range-field', 'disabled-field'] },
  { id: 'foundation-selection', states: ['selected', 'unselected', 'locked-group'] },
  { id: 'foundation-layout', states: ['row', 'actions-bar', 'wrapping-row'] },
  { id: 'foundation-motion', states: ['animated', 'reduced-motion'] },
  { id: 'feedback-toast', states: ['text-toast', 'achievement-toast'] },
  { id: 'feedback-confirm', states: ['idle', 'armed-countdown', 'confirm-ready'] },
];
