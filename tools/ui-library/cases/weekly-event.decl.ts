import { caseDeclaration } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 2;
export const caseDecls = [
  ...['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch', 'late-rules'].map(state => ({ id: `weekly-event-${state}`, states: state === 'supported' ? [state, 'difficulty-0', 'difficulty-1', 'difficulty-2'] : [state] }))
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...['ui-module', 'control:button#weekly-event-toggle', 'control:button#weekly-event-close', 'control:button#weekly-event-bot', 'control:button#weekly-event-quick', 'control:button#weekly-event-host', 'control:button#weekly-event-retry'].map(id => at(`${C}weekly-event-entry.ts`, id, 'weekly event admission', ['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch', 'late-rules'], ['weekly-event-supported', 'weekly-event-unsupported', 'weekly-event-probing', 'weekly-event-error', 'weekly-event-compound', 'weekly-event-boundary', 'weekly-event-no-profile', 'weekly-event-purist', 'weekly-event-mismatch', 'weekly-event-late-rules'])),
  ...['bot', 'quick', 'host'].map(action => at('src/ui/text-keys.ts', `registry:EVENT_ACTIONS.${action}`, 'weekly event start button', ['supported'], ['weekly-event-supported'])),
  at('src/ui/text-keys.ts', 'registry:EVENT_ACTIONS.retry', 'weekly event start button', ['unsupported'], ['weekly-event-unsupported']),
];
