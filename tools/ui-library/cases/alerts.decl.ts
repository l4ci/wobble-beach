import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

export const order = 123;
const TAB_STATES = ['folded', 'off', 'on', 'reminders', 'blocked', 'home-screen', 'home-screen-guest', 'in-app', 'unsupported', 'guest', 'unavailable', 'loading', 'tested', 'failed', 'dropped'];
const OFFER_STATES = ['waiting', 'request', 'done', 'later', 'refused', 'invite-over', 'room-gone'];
export const caseDecls = [kase('settings-alerts', ...TAB_STATES), kase('push-offer', ...OFFER_STATES)];
export const decl = caseDeclaration(caseDecls);

const X = 'src/ui/contracts/alerts.ts';
const F = `${U}settings-alerts.ts`;
const O = `${C}push-offer.ts`;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(F, 'ui-module', 'the Alerts tab (#3210)', TAB_STATES, ['settings-alerts']),
  at(`${C}fold.ts`, 'ui-module', 'folded groups of message types (#3260)', ['folded', 'on'], ['settings-alerts']),
  at(F, 'control:button~alerts.signIn', 'sign-in button of a guest', ['guest', 'home-screen-guest'], ['settings-alerts']),
  at(F, 'control:button#al-test', 'sends a test message', ['on', 'tested'], ['settings-alerts']),
  ...(['loading', 'home-screen', 'in-app', 'unsupported', 'guest', 'unavailable', 'blocked', 'off', 'on'] as const).map(state => at(X, `state:AlertsState.${state}`, 'situation of the device', [state], ['settings-alerts'])),
  ...(['tested', 'failed', 'dropped'] as const).map(note => at(X, `state:AlertsView.note.${note}`, 'note of the tab', [note], ['settings-alerts'])),
  at(O, 'ui-module', 'offer of messages (#3210)', OFFER_STATES, ['push-offer']),
  at(O, 'control:button#po-yes', 'accepts the offer', ['waiting', 'request'], ['push-offer']),
  at(O, 'control:button#po-no', 'declines the offer', ['waiting', 'request'], ['push-offer']),
  at(X, 'state:PushOfferView.reason.waiting', 'offer in the waiting room', ['waiting'], ['push-offer']),
  at(X, 'state:PushOfferView.reason.request', 'offer after a friend request', ['request'], ['push-offer']),
  ...([['ask', 'waiting'], ['done', 'done'], ['later', 'later'], ['refused', 'refused']] as const).map(([stage, state]) => at(X, `state:PushOfferView.stage.${stage}`, 'answer of the offer', [state], ['push-offer'])),
];
