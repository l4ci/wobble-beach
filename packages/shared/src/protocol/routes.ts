import { isPlaytestState, isPlaytestVoteMessage } from './playtest';
import { isAdminAccounts, isAdminPlaytest, isAdminPlaytestNumbers, isAdminPlaytestNumbersWrite, isAdminStats } from './admin';
import { isFeedbackMessage, isFeedbackReply, isFeedbackState } from './feedback';
import { isAdminFeedbackMessages, isAdminFeedbackRatings } from './admin-feedback';
import { isAdminConnections } from './admin-connections';
import {
  isAccountConfirmRequest, isAccountDeleteLinkRequest, isAccountDeleteRequest, isAccountLoginCodeRequest, isAccountLoginRequest, isAccountSave,
  isAccountLogoutOthersCodeRequest, isAccountLogoutOthersRequest, isAccountSaveCandidates, isAccountSavePoll, isAccountSaveWriteRequest, isAccountSelectionRequest, isSentReply, isSessionReply,
} from './account';
import { isBoardEntry, isBoardEntryWrite, isBoardHiddenWrite, isBoardVisibilityWrite } from './board';
import { isAccountRating } from './rating';
import { isReferralInvitationReply, isReferralPendingRequest, isReferralsReply } from './referral';
import { isLeaderboardReply } from './leaderboard';
import { isMatchPublicIdCheck, isMatchPublicIdVerdict, isPublicProfile } from './profile';
import { isFriendRequestReply, isFriendRequestWrite, isFriendSearchReply, isFriendSearchRequest, isFriendSettingsWrite, isFriendsReply } from './friends';
import { isPresencePass, isPresenceSettingsWrite } from './presence';
import { isReplayListReply, isShareReply } from './replay';
import { isMatchCheckpoint, isMatchJoinRequest, isMatchRankedPass, isMatchRankedPassRequest, isMatchStartReply, isMatchSubmission, isMatchTicket, isMatchTicketRequest, isMatchTicketStatus, isMatchVerdict, isQuestVisitRequest } from './match';
import { isAchievementClaimReply, isAchievementClaimRequest, isQuestClaimReply, isQuestClaimRequest, isShopPurchaseReply, isShopPurchaseRequest, isShopSetPurchaseReply, isShopSetPurchaseRequest } from './shop';
import { isAchievementRewardsReply, isEconomyReply } from './economy';
import { isTournamentBracket, isTournamentBracketRequest, isTournamentRegistration, isTournamentRegistrationReply } from './tournament';
import { isConnectFailureReport, isConnectSuccessReport } from './connect-failure';
import { isTourPass } from './tournament-room';
import { isVisitMessage } from './visit';
import { isDeviceReply, isPullReply, isPushReply, isPushRequest } from './sync';

/**
 * Path prefix of the cloud save routes (guest sync and account saves). `/v4` (#1347 T2): its replies say whether the server
 * owns the economy (`economy`), and while it does the server stores its own values of the protected fields. The server also
 * serves the previous prefix unchanged until the economy is live, then answers it 426 like the older ones.
 */
export const SAVE_ROUTE_PREFIX = '/v4';
export const PREVIOUS_SAVE_ROUTE_PREFIX = '/v3';
const SAVES = `${SAVE_ROUTE_PREFIX}/account/saves`;
const PREVIOUS_SAVES = `${PREVIOUS_SAVE_ROUTE_PREFIX}/account/saves`;
/** The same save route under the previous prefix (`/v3`); the server registers both. */
export const previousSavePath = (path: string): string => PREVIOUS_SAVE_ROUTE_PREFIX + path.slice(SAVE_ROUTE_PREFIX.length);
/** A save route of the previous prefix, matched or not (`/v3/sync`, `/v3/account/saves` and below). */
export const isPreviousSavePath = (path: string): boolean => path === `${PREVIOUS_SAVE_ROUTE_PREFIX}/sync` || path === PREVIOUS_SAVES || path.startsWith(`${PREVIOUS_SAVES}/`);

/**
 * One entry per endpoint: method, path and the guards of the request body (`req`) and reply (`res`; absent where the
 * client reads no body or an opaque one). Server and client take paths from here; the table also derives the
 * cloud-readiness check (`isCloudPath`). A `:name` segment is a path parameter: Fastify registers the pattern, the
 * client fills it with `routePath`.
 */
export const ROUTES = {
  deviceCreate: { method: 'POST', path: '/devices', res: isDeviceReply },
  syncPush: { method: 'POST', path: `${SAVE_ROUTE_PREFIX}/sync`, req: isPushRequest, res: isPushReply },
  syncPull: { method: 'GET', path: `${SAVE_ROUTE_PREFIX}/sync`, res: isPullReply },
  accountSession: { method: 'GET', path: '/account', res: isSessionReply },
  accountLogin: { method: 'POST', path: '/account/login', req: isAccountLoginRequest, res: isSentReply },
  accountConfirm: { method: 'POST', path: '/account/confirm', req: isAccountConfirmRequest, res: isSessionReply },
  /** Completes a login with the 6-digit code from the mail, in the browser that requested it. */
  accountLoginCode: { method: 'POST', path: '/account/login/code', req: isAccountLoginCodeRequest, res: isSessionReply },
  accountLogout: { method: 'POST', path: '/account/logout' },
  /** Sign out other devices (#2649): mails a 6-digit code to the account's address, bound to this session. */
  accountLogoutOthersCode: { method: 'POST', path: '/account/logout-others/code', req: isAccountLogoutOthersCodeRequest, res: isSentReply },
  /** Ends every other session of the account; 204. A refused code answers 403 or 429, never 401. The same code again ends nothing more. */
  accountLogoutOthers: { method: 'POST', path: '/account/logout-others', req: isAccountLogoutOthersRequest },
  /** Slow keep-alive of a signed-in, visible page: records last-online. Session cookie and CSRF token like logout; 204. */
  accountHeartbeat: { method: 'POST', path: '/account/heartbeat' },
  accountDeleteLink: { method: 'POST', path: '/account/delete-link', req: isAccountDeleteLinkRequest, res: isSentReply },
  accountDelete: { method: 'POST', path: '/account/delete', req: isAccountDeleteRequest },
  accountSavesRead: { method: 'GET', path: SAVES, res: isAccountSaveCandidates },
  /** Cheap idle poll of `accountSavesRead`: the query carries the revisions the client holds; equal revisions answer `{ unchanged: true }`. */
  accountSavesPoll: { method: 'GET', path: `${SAVES}/poll`, res: isAccountSavePoll },
  accountSavesWrite: { method: 'PUT', path: SAVES, req: isAccountSaveWriteRequest, res: isAccountSave },
  accountSavesSelect: { method: 'POST', path: `${SAVES}/select`, req: isAccountSelectionRequest, res: isAccountSave },
  adminAccounts: { method: 'GET', path: '/admin/accounts', res: isAdminAccounts },
  adminStats: { method: 'GET', path: '/admin/stats', res: isAdminStats },
  adminConnections: { method: 'GET', path: '/admin/connections', res: isAdminConnections },
  adminPlaytest: { method: 'GET', path: '/admin/playtest', res: isAdminPlaytest },
  /** The numbers of the playtest moves (#3065). The write makes them the active set: 400 `invalid-numbers`, 409 `numbers-changed` when another set is active by now. */
  adminPlaytestNumbers: { method: 'GET', path: '/admin/playtest/numbers', res: isAdminPlaytestNumbers },
  adminPlaytestNumbersWrite: { method: 'PUT', path: '/admin/playtest/numbers', req: isAdminPlaytestNumbersWrite, res: isAdminPlaytestNumbers },
  /** Feedback and bug reports (#3096): the ratings; the messages of one kind (`?kind=`, `?cursor=`), newest first; the replay of a bug report as it was sent, 404 without one. */
  adminFeedbackRatings: { method: 'GET', path: '/admin/feedback/ratings', res: isAdminFeedbackRatings },
  adminFeedbackMessages: { method: 'GET', path: '/admin/feedback/messages', res: isAdminFeedbackMessages },
  adminFeedbackReplay: { method: 'GET', path: '/admin/feedback/replays/:id' },
  accountReplays: { method: 'GET', path: '/account/replays', res: isReplayListReply },
  accountReplayRead: { method: 'GET', path: '/account/replays/:id' },
  accountReplayPut: { method: 'PUT', path: '/account/replays/:id' },
  accountReplayDelete: { method: 'DELETE', path: '/account/replays/:id' },
  /** The signed-in account's own public board entry (profile id, name, flag, chosen, visibility). No e-mail, no account id. */
  boardEntryRead: { method: 'GET', path: '/account/board-entry', res: isBoardEntry },
  /** Publishes profile id, name, flag and `chosen`; never touches the visibility. 400 `invalid-board-entry` for a refused body. */
  boardEntryWrite: { method: 'PUT', path: '/account/board-entry', req: isBoardEntryWrite, res: isBoardEntry },
  /** Sets only the server-owned visibility (#2325 T3, Public or Private); the same value on every device of the account. */
  boardEntryVisibility: { method: 'PUT', path: '/account/board-entry/visibility', req: isBoardVisibilityWrite, res: isBoardEntry },
  /** The visibility as clients from before #2325 T3 set it (`hidden: true` is private); goes in a later release. */
  boardEntryHidden: { method: 'PUT', path: '/account/board-entry/hidden', req: isBoardHiddenWrite, res: isBoardEntry },
  /** The signed-in account's Elo rating from verified ranked results (#1331): `{ rating, games, provisional }`, or `{ rating: null }` before its first rated game. */
  accountRating: { method: 'GET', path: '/account/rating', res: isAccountRating },
  /** Invite friends (#1703): a guest device keeps the code of an invite link (device key only). 204; 409 `not-a-guest` for a linked device. */
  referralPending: { method: 'PUT', path: `${SAVE_ROUTE_PREFIX}/referral/pending`, req: isReferralPendingRequest },
  /** The invite question of a `?ref=` link (#1806): the inviter's board name and the reward gold. Public read; 404 `unknown-referral`. */
  referralInvitation: { method: 'GET', path: `${SAVE_ROUTE_PREFIX}/referral/invitation/:code`, res: isReferralInvitationReply },
  /** The signed-in account's invite code, link and invited players (session and device). */
  accountReferrals: { method: 'GET', path: `${SAVE_ROUTE_PREFIX}/account/referrals`, res: isReferralsReply },
  /** Marks the account's paid referrals as seen, so the reward toast shows once; 204. */
  accountReferralsSeen: { method: 'POST', path: `${SAVE_ROUTE_PREFIX}/account/referrals/seen` },
  /** The ranked board (#1333): top 100 and the caller's own position. Signed-in only; no e-mail, account id or profile id. */
  leaderboard: { method: 'GET', path: '/leaderboard', res: isLeaderboardReply },
  /** Match tickets and verified results (#1078, slice 2); registered only when the server env `MATCH_VERIFY=1` is set. */
  matchTicket: { method: 'POST', path: '/account/matches/tickets', req: isMatchTicketRequest, res: isMatchTicket },
  matchJoin: { method: 'POST', path: '/account/matches/tickets/:id/join', req: isMatchJoinRequest, res: isMatchTicket },
  matchResult: { method: 'POST', path: '/account/matches/tickets/:id/result', req: isMatchSubmission, res: isMatchVerdict },
  matchCheckpoint: { method: 'POST', path: '/account/matches/tickets/:id/checkpoint', req: isMatchCheckpoint },
  matchStatus: { method: 'GET', path: '/account/matches/tickets/:id', res: isMatchTicketStatus },
  /**
   * The start mark of a local ticket (#2706): its match starts, so the ticket can no longer be released. `200 { seed }`: the
   * only place the match seed of a local ticket goes out, the same for every repeat. A client from before #2706 never sends it,
   * so it has no seed from this server and its local logs are refused.
   */
  matchStart: { method: 'POST', path: '/account/matches/tickets/:id/start', res: isMatchStartReply },
  /** Gives back a local ticket the client will not play (#2706): `204`, the ticket closes void (`released`); `409 ticket-started` after the start mark. */
  matchRelease: { method: 'POST', path: '/account/matches/tickets/:id/release' },
  /** Whether the other seat's hello public id belongs to that seat's account (#2370); only then does a replay link its name. */
  matchPublicId: { method: 'POST', path: '/account/matches/tickets/:id/public-id', req: isMatchPublicIdCheck, res: isMatchPublicIdVerdict },
  /** A single-use pass for the signal socket's ranked queue (#1330); the account proves itself here, the socket carries no account. */
  matchRankedPass: { method: 'POST', path: '/account/matches/ranked', req: isMatchRankedPassRequest, res: isMatchRankedPass },
  /** Server quests (#1345), shadow: the W01 visit event of a profile; registered with the match routes (`MATCH_VERIFY=1`). */
  questVisit: { method: 'POST', path: '/account/quests/visit', req: isQuestVisitRequest },
  /** A shop purchase booked in the shadow ledger (#1344); registered only with `MATCH_VERIFY=1`, like the match routes. */
  shopPurchase: { method: 'POST', path: '/account/shop/purchases', req: isShopPurchaseRequest, res: isShopPurchaseReply },
  /** A set purchase (#1511): every missing part of a set at the set price, booked once per request id; registered with the item purchase. */
  shopSetPurchase: { method: 'POST', path: '/account/shop/set-purchases', req: isShopSetPurchaseRequest, res: isShopSetPurchaseReply },
  /** Server reached tiers for the claim view (#1485); authenticated and live-gated like the economy read. */
  achievementRewards: { method: 'GET', path: '/account/achievements/:profileId', res: isAchievementRewardsReply },
  /** One profile's server economy (#1346): `{ live: false }` alone until the server env `ECONOMY_LIVE=1`; registered with the match routes (`MATCH_VERIFY=1`). */
  accountEconomy: { method: 'GET', path: '/account/economy/:profileId', res: isEconomyReply },
  /** An achievement tier claim booked in the shadow ledger (#1409); registered only with `MATCH_VERIFY=1`, like the purchase. */
  achievementClaim: { method: 'POST', path: '/account/achievements/claim', req: isAchievementClaimRequest, res: isAchievementClaimReply },
  /** A finished quest's gold claimed and booked in the shadow ledger (#1408 AC-5); registered only with `MATCH_VERIFY=1`, like the achievement claim. */
  questClaim: { method: 'POST', path: '/account/quests/claim', req: isQuestClaimRequest, res: isQuestClaimReply },
  /** The podium of a won local tournament (#1346 T6), booked in the shadow ledger; registered only with `MATCH_VERIFY=1`, like the match routes. */
  tournamentRegistration: { method: 'POST', path: '/account/tournaments', req: isTournamentRegistration, res: isTournamentRegistrationReply },
  /** A server-issued bracket (#1497): the tournament tickets name it and it pays its podium once; registered only with `MATCH_VERIFY=1`. */
  tournamentBracket: { method: 'POST', path: '/account/tournaments/brackets', req: isTournamentBracketRequest, res: isTournamentBracket },
  replayShare: { method: 'POST', path: '/replays/share', res: isShareReply },
  replayShared: { method: 'GET', path: '/replays/:shareId' },
  /**
   * A public profile by its public id (#2325), with or without a session; 404 `not-found` for an unknown or private one. A Friends
   * profile (#2326) answers its friends and its owner in full, everyone else 403 `FriendsOnlyProfile`. With a session the reply
   * carries `relation` and `canRequest`.
   */
  publicProfile: { method: 'GET', path: '/profiles/:publicId', res: isPublicProfile },
  /** Friends (#2326): the signed-in account's friends, open requests both ways and its 'Allow friend requests' switch. */
  friendsRead: { method: 'GET', path: '/account/friends', res: isFriendsReply },
  /** Finds players by name or number (#3067), at most 10. A POST so the text stays out of the URL; it changes nothing. */
  friendSearch: { method: 'POST', path: '/account/friends/search', req: isFriendSearchRequest, res: isFriendSearchReply },
  /** Sends a request to a public id; refusals are `FriendRefusal` bodies. */
  friendRequestSend: { method: 'POST', path: '/account/friends/requests', req: isFriendRequestWrite, res: isFriendRequestReply },
  /** The receiver accepts the open request of `:publicId`; 204. */
  friendRequestAccept: { method: 'POST', path: '/account/friends/requests/:publicId/accept' },
  /** The receiver declines the open request of `:publicId` (starts the 30-day cooldown); 204. */
  friendRequestDecline: { method: 'POST', path: '/account/friends/requests/:publicId/decline' },
  /** The sender withdraws its open request to `:publicId`; 204. */
  friendRequestWithdraw: { method: 'DELETE', path: '/account/friends/requests/:publicId' },
  /** Either friend ends the friendship with `:publicId`; 204. */
  friendRemove: { method: 'DELETE', path: '/account/friends/:publicId' },
  /** Sets 'Allow friend requests'; 204. */
  friendSettings: { method: 'PUT', path: '/account/friends/settings', req: isFriendSettingsWrite },
  /** A single-use pass for the presence socket (#2327, `/presence`); the account proves itself here, the socket redeems it with `hello`. 201. */
  presencePass: { method: 'POST', path: '/account/presence/pass', res: isPresencePass },
  /** Sets 'Show my status to friends' (#2327); off reads as offline to every friend. 204. */
  presenceSettings: { method: 'PUT', path: '/account/presence/settings', req: isPresenceSettingsWrite },
  /** The running matches anybody may watch (#2895), for one simulation version (`?sim=`); 404 while the server has live watching off. Public: not a cloud path. */
  watchMatches: { method: 'GET', path: '/watch/matches' },
  /** A single-use pass for the tournament socket (#2892, `/tournament`), for an account or a guest device; the socket redeems it with its first message. 201. Public: not a cloud path. */
  tournamentPass: { method: 'POST', path: '/tournament/pass', res: isTourPass },
  /** The tournament rooms that wait for players (#2892, `TourRoomsReply`): the public ones, and with a session the private ones of friends. A server without it answers 404. Public: not a cloud path. */
  tournamentRooms: { method: 'GET', path: '/tournament/rooms' },
  connectFailure: { method: 'POST', path: '/connect-failures', req: isConnectFailureReport },
  /** Anonymous success report of a link that opened (#2581): path and time to link only; answers 204. A server without it answers 404, which the client ignores. */
  connectSuccess: { method: 'POST', path: '/connect-successes', req: isConnectSuccessReport },
  /** Anonymous visit heartbeat and funnel events; answers 204. Public: not a cloud path. */
  visit: { method: 'POST', path: '/visit', req: isVisitMessage },
  /** Whether the server takes votes on the playtest now (#2982). A server without it answers 404: no votes. Public: not a cloud path. */
  playtest: { method: 'GET', path: '/playtest', res: isPlaytestState },
  /** One device's opinion on the moves; replaces its last one, and an empty one deletes it. 204. Public: not a cloud path. */
  playtestVote: { method: 'POST', path: '/playtest/votes', req: isPlaytestVoteMessage },
  /** Whether the server takes feedback now (#3096). A server without it answers 404: it takes none. Public: not a cloud path. */
  feedback: { method: 'GET', path: '/feedback', res: isFeedbackState },
  /** A rating, a text or a bug report. `account: true` needs the login and CSRF token (401 without); `account: false` must carry neither login nor device key (400). Public: not a cloud path. */
  feedbackSend: { method: 'POST', path: '/feedback', req: isFeedbackMessage, res: isFeedbackReply },
} as const;

/** A route path with its `:name` parameters filled in (URL-encoded). Throws for `.` and `..`, which encoding leaves as dot segments. */
export const routePath = (path: string, params: Record<string, string> = {}): string =>
  path.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name] ?? '';
    if (value === '.' || value === '..') throw new Error(`routePath: parameter "${name}" must not be a dot segment`);
    return encodeURIComponent(value);
  });

/** The invitation route's fixed part; its `:code` segment makes it a prefix, not an exact path. */
const INVITATIONS = ROUTES.referralInvitation.path.slice(0, -':code'.length);
/** The public profile route's fixed part (#2325); its `:publicId` segment makes it a prefix. */
const PROFILES = ROUTES.publicProfile.path.slice(0, -':publicId'.length);
const CLOUD_EXACT: ReadonlySet<string> = new Set([
  ROUTES.deviceCreate.path, ROUTES.syncPush.path, SAVES, ROUTES.accountSession.path, ROUTES.adminStats.path, ROUTES.adminAccounts.path, ROUTES.replayShare.path, ROUTES.leaderboard.path,
  ROUTES.adminConnections.path, ROUTES.adminPlaytest.path, ROUTES.adminPlaytestNumbers.path, ROUTES.referralPending.path, ROUTES.accountReferrals.path, ROUTES.accountReferralsSeen.path,
]);
/** Paths that fail closed (503) until the cloud is ready: the device, save (both prefixes), account, admin, share, leaderboard, referral and profile routes. */
export const isCloudPath = (path: string): boolean => CLOUD_EXACT.has(path) || path.startsWith(`${SAVES}/`) || isPreviousSavePath(path) || path.startsWith('/account/') || path.startsWith('/admin/feedback/') || path.startsWith(INVITATIONS) || path.startsWith(PROFILES);

type Guarded<K extends keyof typeof ROUTES, F extends 'req' | 'res'> = (typeof ROUTES)[K] extends { [P in F]: (v: unknown) => v is infer T } ? T : never;
/** Request body / reply type of a route, as its guard narrows it. */
export type Req<K extends keyof typeof ROUTES> = Guarded<K, 'req'>;
export type Res<K extends keyof typeof ROUTES> = Guarded<K, 'res'>;
