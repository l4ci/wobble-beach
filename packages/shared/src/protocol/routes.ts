import { isAdminAccounts, isAdminStats } from './admin';
import { isAccountSave, isAccountSaveCandidates, isAccountSavePoll, isSentReply, isSessionReply } from './account';
import { isIceReply } from './ice';
import { isReplayListReply, isShareReply } from './replay';
import { isMatchCheckpoint, isMatchJoinRequest, isMatchSubmission, isMatchTicket, isMatchTicketRequest, isMatchTicketStatus, isMatchVerdict, isQuestVisitRequest } from './match';
import { isAchievementClaimReply, isAchievementClaimRequest, isShopPurchaseReply, isShopPurchaseRequest } from './shop';
import { isConnectFailureReport } from './connect-failure';
import { isVisitMessage } from './visit';
import { isDeviceReply, isPullReply, isPushReply, isPushRequest } from './sync';

/** Path prefix of the cloud save routes (guest sync and account saves). The server answers 426 on the older prefixes. */
export const SAVE_ROUTE_PREFIX = '/v3';
const SAVES = `${SAVE_ROUTE_PREFIX}/account/saves`;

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
  accountLogin: { method: 'POST', path: '/account/login', res: isSentReply },
  accountConfirm: { method: 'POST', path: '/account/confirm', res: isSessionReply },
  /** Completes a login with the 6-digit code from the mail, in the browser that requested it. */
  accountLoginCode: { method: 'POST', path: '/account/login/code', res: isSessionReply },
  accountLogout: { method: 'POST', path: '/account/logout' },
  /** Slow keep-alive of a signed-in, visible page: records last-online. Session cookie and CSRF token like logout; 204. */
  accountHeartbeat: { method: 'POST', path: '/account/heartbeat' },
  accountDeleteLink: { method: 'POST', path: '/account/delete-link', res: isSentReply },
  accountDelete: { method: 'POST', path: '/account/delete' },
  accountSavesRead: { method: 'GET', path: SAVES, res: isAccountSaveCandidates },
  /** Cheap idle poll of `accountSavesRead`: the query carries the revisions the client holds; equal revisions answer `{ unchanged: true }`. */
  accountSavesPoll: { method: 'GET', path: `${SAVES}/poll`, res: isAccountSavePoll },
  accountSavesWrite: { method: 'PUT', path: SAVES, res: isAccountSave },
  accountSavesSelect: { method: 'POST', path: `${SAVES}/select`, res: isAccountSave },
  adminAccounts: { method: 'GET', path: '/admin/accounts', res: isAdminAccounts },
  adminStats: { method: 'GET', path: '/admin/stats', res: isAdminStats },
  accountReplays: { method: 'GET', path: '/account/replays', res: isReplayListReply },
  accountReplayRead: { method: 'GET', path: '/account/replays/:id' },
  accountReplayPut: { method: 'PUT', path: '/account/replays/:id' },
  accountReplayDelete: { method: 'DELETE', path: '/account/replays/:id' },
  /** Match tickets and verified results (#1078, slice 2); registered only when the server env `MATCH_VERIFY=1` is set. */
  matchTicket: { method: 'POST', path: '/account/matches/tickets', req: isMatchTicketRequest, res: isMatchTicket },
  matchJoin: { method: 'POST', path: '/account/matches/tickets/:id/join', req: isMatchJoinRequest, res: isMatchTicket },
  matchResult: { method: 'POST', path: '/account/matches/tickets/:id/result', req: isMatchSubmission, res: isMatchVerdict },
  matchCheckpoint: { method: 'POST', path: '/account/matches/tickets/:id/checkpoint', req: isMatchCheckpoint },
  matchStatus: { method: 'GET', path: '/account/matches/tickets/:id', res: isMatchTicketStatus },
  /** Server quests (#1345), shadow: the W01 visit event of a profile; registered with the match routes (`MATCH_VERIFY=1`). */
  questVisit: { method: 'POST', path: '/account/quests/visit', req: isQuestVisitRequest },
  /** A shop purchase booked in the shadow ledger (#1344); registered only with `MATCH_VERIFY=1`, like the match routes. */
  shopPurchase: { method: 'POST', path: '/account/shop/purchases', req: isShopPurchaseRequest, res: isShopPurchaseReply },
  /** An achievement tier claim booked in the shadow ledger (#1409); registered only with `MATCH_VERIFY=1`, like the purchase. */
  achievementClaim: { method: 'POST', path: '/account/achievements/claim', req: isAchievementClaimRequest, res: isAchievementClaimReply },
  replayShare: { method: 'POST', path: '/replays/share', res: isShareReply },
  replayShared: { method: 'GET', path: '/replays/:shareId' },
  ice: { method: 'GET', path: '/ice', res: isIceReply },
  connectFailure: { method: 'POST', path: '/connect-failures', req: isConnectFailureReport },
  /** Anonymous visit heartbeat and funnel events; answers 204. Public: not a cloud path. */
  visit: { method: 'POST', path: '/visit', req: isVisitMessage },
} as const;

/** A route path with its `:name` parameters filled in (URL-encoded). Throws for `.` and `..`, which encoding leaves as dot segments. */
export const routePath = (path: string, params: Record<string, string> = {}): string =>
  path.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name] ?? '';
    if (value === '.' || value === '..') throw new Error(`routePath: parameter "${name}" must not be a dot segment`);
    return encodeURIComponent(value);
  });

const CLOUD_EXACT: ReadonlySet<string> = new Set([
  ROUTES.deviceCreate.path, ROUTES.syncPush.path, SAVES, ROUTES.accountSession.path, ROUTES.adminStats.path, ROUTES.adminAccounts.path, ROUTES.replayShare.path,
]);
/** Paths that fail closed (503) until the cloud is ready: the device, save, account, admin and share routes. */
export const isCloudPath = (path: string): boolean => CLOUD_EXACT.has(path) || path.startsWith(`${SAVES}/`) || path.startsWith('/account/');

type Guarded<K extends keyof typeof ROUTES, F extends 'req' | 'res'> = (typeof ROUTES)[K] extends { [P in F]: (v: unknown) => v is infer T } ? T : never;
/** Request body / reply type of a route, as its guard narrows it. */
export type Req<K extends keyof typeof ROUTES> = Guarded<K, 'req'>;
export type Res<K extends keyof typeof ROUTES> = Guarded<K, 'res'>;
