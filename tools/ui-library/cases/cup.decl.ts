import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 38;
export const caseDecls = [
  kase('cup-list', 'rooms', 'friend', 'full', 'own-room', 'empty', 'loading', 'error', 'stale', 'refused'),
  kase('cup-new', 'form', 'not-known', 'link-only', 'no-profile', 'public', 'not-known-public', 'guest-form', 'full-size', 'custom'),
  kase('cup-room-host', 'room', 'picked', 'start-early', 'too-few', 'away', 'reconnecting', 'public-room', 'leave-asked', 'leave-asked-started', 'leave-answered-late', 'editing'),
  kase('cup-room-guest', 'guest', 'no-watching'),
  kase('cup-invite', 'online', 'invited', 'in-match', 'error', 'nobody', 'room-button'),
  kase('tour-offer', 'offer', 'offer-custom'),
  kase('cup-run-ready', 'ready', 'pressed', 'opponent-gone', 'again', 'starting', 'told', 'stranded', 'way-back', 'give-up'),
  kase('cup-run-wait', 'wait', 'out'),
  kase('cup-run-watch', 'running', 'none', 'full', 'ended', 'own-match', 'own-ready'),
  kase('cup-end', 'podium', 'prize', 'no-winner'),
  kase('cup-ended', 'connecting', 'kicked', 'banned', 'offline'),
];
export const decl = caseDeclaration(caseDecls);

const O = `${C}tour-offer.ts`, I = 'src/ui/contracts/tour-invites.ts';
const S = `${U}cup.ts`, T = 'src/ui/contracts/online-tournament.ts', D = 'src/ui/screens/defs.ts', B = `${C}bracket.ts`;
const ALL = ['cup-list', 'cup-new', 'cup-room-host', 'cup-room-guest', 'cup-run-ready', 'cup-run-wait', 'cup-run-watch', 'cup-end', 'cup-ended'];
const ALL_STATES = ['rooms', 'form', 'room', 'guest', 'ready', 'wait', 'running', 'podium', 'connecting', 'kicked'];
const phase = (name: string, states: string[], cases: string[]): Obligation => at(T, `state:CupPhase.${name}`, 'phase of the tournament', states, cases);
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', S], ['screen:m-cup', D]] as const).map(([id, file]) => at(file, id, 'tournament between devices', ALL_STATES, ALL)),
  at(`${U}cup-model.ts`, 'ui-module', 'what the tournament asks of the player', ['form', 'ready', 'wait', 'out', 'podium'], ['cup-new', 'cup-run-ready', 'cup-run-wait', 'cup-end']),
  at(S, 'control:button.btn', 'actions of the tournament', ['form', 'room', 'guest', 'ready', 'podium', 'kicked'], ['cup-new', 'cup-room-host', 'cup-room-guest', 'cup-run-ready', 'cup-end', 'cup-ended']),
  at(S, 'control:button.btn@2', 'join a room of the list', ['rooms', 'own-room'], ['cup-list']), at(S, 'control:button.btn@3', 'invite a friend', ['online', 'invited'], ['cup-invite']),
  at(I, 'state:TourInviteFriend.state.online', 'friend in the list', ['online', 'invited'], ['cup-invite']), at(I, 'state:TourInviteFriend.state.match', 'friend in the list', ['in-match'], ['cup-invite']),
  at(O, 'ui-module', 'a friend invites to a tournament', ['offer', 'offer-custom'], ['tour-offer']),
  at(O, 'control:button#to-accept', 'join the tournament', ['offer'], ['tour-offer']), at(O, 'control:button#to-decline', 'decline the invitation', ['offer'], ['tour-offer']),
  at(S, 'control:button.btn@5', 'side actions of the foot as icon buttons (#3253)', ['form', 'room', 'guest', 'podium', 'kicked', 'online'], ['cup-new', 'cup-room-host', 'cup-room-guest', 'cup-end', 'cup-ended', 'cup-invite']),
  at(S, 'control:button.btn@4', 'Watch in a running match of the bracket', ['running', 'full'], ['cup-run-watch']),
  at(S, 'control:button.cup-place', 'a player the host may choose', ['room', 'picked'], ['cup-room-host']),
  at(T, 'state:CupMatch.st.wait', 'state of a match', ['wait'], ['cup-run-wait']), at(T, 'state:CupMatch.st.ready', 'state of a match', ['ready'], ['cup-run-ready']),
  at(T, 'state:CupMatch.st.live', 'state of a match', ['ready', 'starting'], ['cup-run-ready']), at(T, 'state:CupMatch.st.done', 'state of a match', ['podium'], ['cup-end']),
  at(T, 'state:CupMatch.watch.open', 'a running match that can be watched', ['running'], ['cup-run-watch']), at(T, 'state:CupMatch.watch.full', 'a running match without a free place', ['full'], ['cup-run-watch']),
  at(B, 'ui-module', 'bracket with results and live scores', ['ready', 'wait', 'podium'], ['cup-run-ready', 'cup-run-wait', 'cup-end']),
  at(T, 'state:CupPage.list', 'what is on screen before the start', ['rooms'], ['cup-list']), at(T, 'state:CupPage.form', 'what is on screen before the start', ['form'], ['cup-new']), at(T, 'state:CupPage.room', 'what is on screen before the start', ['room'], ['cup-room-host']),
  at(T, 'state:CupList.state.loading', 'answer of the list', ['loading'], ['cup-list']), at(T, 'state:CupList.state.ready', 'answer of the list', ['rooms', 'empty'], ['cup-list']), at(T, 'state:CupList.state.failed', 'answer of the list', ['error'], ['cup-list']),
  phase('new', ['form'], ['cup-new']), phase('connecting', ['connecting'], ['cup-ended']), phase('room', ['room', 'guest'], ['cup-room-host', 'cup-room-guest']),
  phase('running', ['ready', 'wait'], ['cup-run-ready', 'cup-run-wait']), phase('over', ['podium'], ['cup-end']), phase('ended', ['kicked'], ['cup-ended']),
];
