import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 13;
export const caseDecls = [
  kase('account-status', 'idle', 'signed-out', 'sent', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'),
  kase('account-sign-out-refused', 'save-choice-pending'),
  kase('account-code', 'code-field', 'code-wrong', 'code-locked', 'code-busy'),
  kase('account-session', 'anonymous', 'player', 'tagged', 'tagged-chosen', 'admin', 'disabled', 'invalid-link-form'),
  kase('account-form', 'send', 'resend', 'hidden'),
  kase('account-confirmation', 'pending-confirmation'),
  kase('account-busy', 'busy'),
  kase('account-deletion', 'request', 'sent', 'final', 'error', 'deleted', 'busy', 'hidden-signed-out'),
  kase('account-deletion-status', 'idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'),
  kase('account-save-status', 'disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'),
  kase('save-conflict', 'selection', 'confirm', 'tab'),
  kase('save-conflict-economy-live', 'selection', 'confirm'),
  kase('admin-accounts', 'ready', 'empty', 'last-page', 'idle', 'loading', 'error', 'denied', 'rate-limited'),
  kase('admin-tile', 'number', 'zero', 'unavailable', 'size'),
  kase('admin-home', 'ready', 'loading', 'error', 'denied', 'unavailable'),
  kase('admin-system', 'ready', 'loading', 'error', 'denied', 'unavailable', 'rooms-chart', 'rooms-table'),
  kase('admin-tracking', 'recorded', 'period-30', 'zero', 'unavailable', 'older-server', 'loading', 'error', 'denied', 'charts', 'mode-line'),
  kase('admin-status', 'idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'),
  kase('admin-figures', 'accounts', 'devices', 'storage', 'rooms', 'unavailable-value', 'growth')
];
export const decl = caseDeclaration(caseDecls);
