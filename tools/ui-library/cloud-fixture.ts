import type { UiContext } from '../../src/ui/context';
import type { CloudPorts } from '../../src/ui/contracts/cloud';
import type { FriendActionResult } from '../../src/ui/contracts/friends';

const offline: FriendActionResult = { ok: false, error: 'offline' };

/**
 * The cloud ports of a build whose account service answers nothing: signed out, nothing allowed, nothing read. A case
 * overrides the ports it shows (`cloudOf`); the rest stay inert, as production wires them for a guest.
 */
export function inertCloud(): CloudPorts {
  return {
    account: {
      ready: true, open() {},
      view: { enabled: false, session: null, pendingConfirmation: false, busy: false, status: 'signed-out' },
      actions: { refresh: async () => {}, requestLink: async () => {}, confirm: async () => {}, submitCode: async () => {}, logout: async () => {} },
    },
    board: { view: () => ({ status: 'off', visibility: 'public', boardProfileId: null, saving: false, countryChangeAt: null }), setVisibility: async () => {}, choose: async () => {}, publicIdOf: () => null },
    leaderboard: { view: () => ({ status: 'off', reply: null }), refresh: async () => {}, refreshPlace() {}, rankedEnded() {}, open() {}, close() {}, scope: () => 'global', select() {}, mode: () => 'classic', selectMode: async () => {}, lastMode: () => null },
    publicProfiles: { read: async () => ({ state: 'offline' }) },
    friends: {
      view: () => ({ status: 'off', reply: null, pending: [] }), refresh: async () => {}, poll() {}, incoming: () => 0, online: () => 0,
      search: async () => ({ state: 'offline' }), send: async () => offline, accept: async () => offline, decline: async () => offline, withdraw: async () => offline, remove: async () => offline,
      setAllowRequests: async () => offline, setShowStatus: async () => offline,
    },
    friendOffer: { publicId: () => null, send: async () => offline },
    referrals: { offered: false, view: () => ({ status: 'loading', reply: null }), refresh: async () => {}, freshen: async () => {} },
    rating: { read: async () => ({ state: 'error' }) },
    admin: { view: { allowed: false, status: 'idle', stats: null, accounts: null, accountsStatus: 'idle', connections: null, connectionsStatus: 'idle', playtest: null, playtestStatus: 'idle', playtestNumbers: null, playtestNumbersStatus: 'idle', feedbackRatings: null, feedbackRatingsStatus: 'idle', feedback: null, feedbackStatus: 'idle', bugs: null, bugsStatus: 'idle' }, refresh: async () => {}, loadAccounts: async () => {}, loadConnections: async () => {}, loadPlaytest: async () => {}, loadPlaytestNumbers: async () => {}, savePlaytestNumbers: async () => 'failed', loadFeedbackRatings: async () => {}, loadFeedback: async () => {}, watchFeedbackReplay: async () => 'failed', open() {} },
  };
}

/** The context's cloud ports for a case to override; they start inert when the case had none. */
export function cloudOf(ctx: UiContext): CloudPorts {
  return (ctx.cloud ??= inertCloud());
}
