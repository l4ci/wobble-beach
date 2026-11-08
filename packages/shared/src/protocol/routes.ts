import { SAVE_ROUTE_PREFIX } from '../../../../src/config/net';
import { isConnectFailureReport } from './connect-failure';
import { isDeviceReply, isPullReply, isPushReply, isPushRequest } from './sync';

const SAVES = `${SAVE_ROUTE_PREFIX}/account/saves`;

/**
 * One entry per fixed endpoint: method, path and the guards of the request body (`req`) and reply (`res`).
 * Server and client take paths from here; the table also derives the cloud-readiness check (`isCloudPath`).
 * Endpoints with path parameters (`/account/replays/:id`, `/replays/:shareId`) and the session routes under
 * `/account` use the prefixes below.
 */
export const ROUTES = {
  deviceCreate: { method: 'POST', path: '/devices', res: isDeviceReply },
  syncPush: { method: 'POST', path: `${SAVE_ROUTE_PREFIX}/sync`, req: isPushRequest, res: isPushReply },
  syncPull: { method: 'GET', path: `${SAVE_ROUTE_PREFIX}/sync`, res: isPullReply },
  accountSavesRead: { method: 'GET', path: SAVES },
  accountSavesWrite: { method: 'PUT', path: SAVES },
  accountSavesSelect: { method: 'POST', path: `${SAVES}/select` },
  accountSavesSnapshots: { method: 'GET', path: `${SAVES}/snapshots` },
  accountSavesRestore: { method: 'POST', path: `${SAVES}/restore` },
  adminStats: { method: 'GET', path: '/admin/stats' },
  replayShare: { method: 'POST', path: '/replays/share' },
  connectFailure: { method: 'POST', path: '/connect-failures', req: isConnectFailureReport },
} as const;

export const ACCOUNT_SAVES_PATH = SAVES;
export const ACCOUNT_REPLAYS_PATH = '/account/replays';
export const SHARED_REPLAYS_PATH = '/replays';

const CLOUD_EXACT: ReadonlySet<string> = new Set([
  ROUTES.deviceCreate.path, ROUTES.syncPush.path, SAVES, '/account', ROUTES.adminStats.path, ROUTES.replayShare.path,
]);
/** Paths that fail closed (503) until the cloud is ready: the device, save, account, admin and share routes. */
export const isCloudPath = (path: string): boolean => CLOUD_EXACT.has(path) || path.startsWith(`${SAVES}/`) || path.startsWith('/account/');

type Guarded<K extends keyof typeof ROUTES, F extends 'req' | 'res'> = (typeof ROUTES)[K] extends { [P in F]: (v: unknown) => v is infer T } ? T : never;
/** Request body / reply type of a route, as its guard narrows it. */
export type Req<K extends keyof typeof ROUTES> = Guarded<K, 'req'>;
export type Res<K extends keyof typeof ROUTES> = Guarded<K, 'res'>;
