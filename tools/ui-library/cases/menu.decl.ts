import { BINDING_STATES, C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 18;
export const caseDecls = [
  kase('settings-input-bindings', ...BINDING_STATES),
  kase('settings-pad-claim', 'pad-claim-empty', 'pad-claim-set', 'pad-claim-capture', 'pad-claim-disabled'),
  kase('settings-default', 'default', 'tab-input', 'tab-display', 'shake-off', 'shake-on', 'tab-sound', 'purist-help', 'tab-input-bindings-closed', 'tab-input-bindings'),
  kase('settings-tilt-permission', 'tilt-permission'),
  kase('settings-paused-participants', 'paused-participants'),
  kase('settings-admin', 'admin'),
  kase('settings-eight-languages', 'eight-languages'),
  kase('settings-locale-review', 'locale-review'),
  kase('settings-purist', 'purist')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}settings.ts`, 'ui-module', 'screen module', ['default'], ['settings-default']),
  // Pad side claim (#2571): the settings own the disabled phase; the setup cases own the others (screens group).
  at(`${C}pad-claim.ts`, 'state:PadClaimView.phase.disabled', 'claim phase', ['pad-claim-disabled'], ['settings-pad-claim']),
  ...([['app-controls', 'settings-default', 'default'], ['device-options', 'settings-default', 'default'], ['reaction-hint', 'settings-default', 'default'], ['tilt-sensitivity', 'settings-tilt-permission', 'tilt-permission']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at(`${C}binding-editor.ts`, 'ui-module', 'component module', [...BINDING_STATES], ['settings-input-bindings']),
  at(`${C}binding-editor.ts`, 'control:create:button@button', 'binding row and panel button (row, Cancel, Swap, Reset, Retry)', [...BINDING_STATES], ['settings-input-bindings']),
  at(`${C}app-controls.ts`, 'control:button#settings-button', 'icon button', ['default'], ['settings-default']),
  at(`${U}defs.ts`, 'screen:m-settings', 'settings screen', ['default', 'eight-languages', 'locale-review'], ['settings-default', 'settings-eight-languages', 'settings-locale-review']),
  at(`${U}settings.ts`, 'control:button#settings-admin', 'button', ['admin'], ['settings-admin']),
  at(`${U}settings.ts`, 'control:button#settings-feedback', 'button, opens the feedback form (#3096)', ['default'], ['settings-default']),
  at(`${U}settings.ts`, 'control:button#settings-credits', 'button, opens the credits (#1233)', ['default'], ['settings-default']),
  at(`${U}settings.ts`, 'control:button#settings-tilt-calibrate', 'button', ['tilt-permission'], ['settings-tilt-permission']),
  at(`${U}settings.ts`, 'control:create:button@renderSettings', 'device chips', ['paused-participants'], ['settings-paused-participants']),
  // The owner of the binding editor (#838): real key capture on the Input tab; every editor state has its own frame in settings-input-bindings.
  // The button that opens the binding editor (#2589); the closed and the open Input tab are two states of the Settings case.
  at(`${U}settings.ts`, 'control:button#settings-bindings-toggle', 'disclosure button, opens and closes the bindings panel', ['tab-input-bindings-closed', 'tab-input-bindings'], ['settings-default']),
  at(`${U}settings-bindings.ts`, 'ui-module', 'binding editor owner in Settings → Input', ['tab-input-bindings-closed', 'tab-input-bindings'], ['settings-default']),
  ...['gimmicks', 'clouds', 'sun', 'sea', 'shadows', 'particles', 'fps', 'screenShake'].map(flag => at('src/ui/text-keys.ts', `registry:FX_FLAG_ORDER.${flag}`, flag === 'gimmicks' || flag === 'fps' || flag === 'screenShake' ? 'settings effect switch' : 'settings graphics chip', ['tab-display', ...(flag === 'screenShake' ? ['shake-on', 'shake-off'] : [])], ['settings-default'])),
];
