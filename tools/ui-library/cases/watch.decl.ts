import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 37;
export const caseDecls = [
  kase('mode-select-live', 'running', 'running-one', 'none', 'loading', 'failed', 'off'),
  kase('watch-list', 'matches', 'full-match', 'full-notice', 'refreshed', 'single', 'ranked-turbo', 'private'),
  kase('watch-list-empty', 'empty', 'empty-searching'),
  kase('watch-list-loading', 'loading'),
  kase('watch-list-failed', 'failed'),
  kase('watch-view', 'live', 'connecting', 'waiting'),
  kase('watch-view-end', 'winner', 'rematch', 'ended-early', 'ended-rematch'),
  kase('watch-view-unavailable', 'unavailable'),
  kase('watch-view-lost', 'lost'),
  kase('match-viewers', 'one', 'some', 'full', 'none'),
];
export const decl = caseDeclaration(caseDecls);

const L = `${U}watch-list.ts`, V = `${U}watch-view.ts`, S = `${C}live-strip.ts`, T = 'src/ui/contracts/live-watch.ts', D = 'src/ui/screens/defs.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...['ui-module', 'control:button#live-strip'].map(id => at(S, id, 'strip to the running matches', ['running', 'running-one', 'none', 'loading', 'failed', 'off'], ['mode-select-live'])),
  at(`${C}match-viewers.ts`, 'ui-module', 'number of spectators for the players', ['one', 'some', 'full', 'none'], ['match-viewers']),
  at(`${C}live-count.ts`, 'ui-module', 'eye with the number of spectators', ['matches', 'live'], ['watch-list', 'watch-view']),
  at(T, 'state:LiveMatchesView.state.loading', 'list state', ['loading'], ['mode-select-live', 'watch-list-loading']),
  at(T, 'state:LiveMatchesView.state.ready', 'list state', ['running', 'matches', 'empty'], ['mode-select-live', 'watch-list', 'watch-list-empty']),
  at(T, 'state:LiveMatchesView.state.failed', 'list state', ['failed'], ['mode-select-live', 'watch-list-failed']),
  at(T, 'state:LiveMatchesView.state.off', 'list state', ['off'], ['mode-select-live']),
  ...(['connecting', 'live', 'waiting'] as const).map(phase => at(T, `state:LiveMatchPhase.${phase}`, 'phase of the watched match', [phase], ['watch-view'])),
  at(T, 'state:LiveMatchPhase.over', 'phase of the watched match', ['winner', 'rematch', 'ended-early', 'ended-rematch'], ['watch-view-end']),
  ...(['unavailable', 'lost'] as const).map(phase => at(T, `state:LiveMatchPhase.${phase}`, 'phase of the watched match', [phase], [`watch-view-${phase}`])),
  ...([['ui-module', L], ['screen:m-watch', D]] as const).map(([id, file]) => at(file, id, 'list of running matches', ['matches', 'empty', 'loading', 'failed'], ['watch-list', 'watch-list-empty', 'watch-list-loading', 'watch-list-failed'])),
  ...(['quick', 'ranked', 'event'] as const).map(kind => at(L, `registry:WATCH_KINDS.${kind}`, 'kind of match on a card', ['matches'], ['watch-list'])),
  at(L, 'registry:WATCH_KINDS.private', 'kind of match on a card', ['private'], ['watch-list']),
  at(L, 'control:button.rp-round', 'watch a match', ['matches', 'refreshed'], ['watch-list']),
  at(L, 'control:button.btn', 'match without a free place', ['full-match', 'full-notice'], ['watch-list']),
  at(L, 'control:button#wl-quick', 'start an own match', ['empty', 'empty-searching'], ['watch-list-empty']),
  at(L, 'control:button#wl-retry', 'load the list again', ['failed'], ['watch-list-failed']),
  ...([['ui-module', V], ['screen:m-watch-view', D]] as const).map(([id, file]) => at(file, id, 'spectator view', ['live', 'connecting', 'waiting', 'winner', 'ended-early', 'unavailable', 'lost'], ['watch-view', 'watch-view-end', 'watch-view-unavailable', 'watch-view-lost'])),
  ...(['wv-menu', 'wv-list'] as const).map(id => at(V, `control:button#${id}`, 'way on after a watched match', ['winner', 'ended-early', 'unavailable', 'lost'], ['watch-view-end', 'watch-view-unavailable', 'watch-view-lost'])),
  at(V, 'control:button#wv-retry', 'connect again', ['lost'], ['watch-view-lost']),
];
