import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CANONICAL_VERSION, encodeInputBody } from '@wobble/shared/match';
import { ROUTES, routePath } from '@wobble/shared/protocol';
import { decodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import type { buildApp } from '../src/app';
import { loadAuthPolicy } from '../src/auth-config';
import { DEFAULT_LIMITS } from '../src/config';
import { tickHz } from '../src/match-endings';
import type { StoredTicket } from '../src/match-store';

// One HTTP fixture set for the match-route suites (memory: matches.test.ts, PostgreSQL: matches.int.test.ts).
export const origin = 'https://wobble-beach.gg';
export const hash = (s: string): string => createHash('sha256').update(s).digest('hex');
const fixtures = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;
export const fixtureOf = (name: string): ConformanceFixture => {
  const fx = fixtures.find(f => f.name === name);
  if (!fx) throw new Error(`no conformance fixture ${name}`);
  return fx;
};

export const TICKETS = ROUTES.matchTicket.path;
export const joinUrl = (id: string): string => routePath(ROUTES.matchJoin.path, { id });
export const resultUrl = (id: string): string => routePath(ROUTES.matchResult.path, { id });
/** The start mark of a local ticket (#2706): a local log counts only from it, so a test marks before the match's wall time passes. */
export const startUrl = (id: string): string => routePath(ROUTES.matchStart.path, { id });
export const releaseUrl = (id: string): string => routePath(ROUTES.matchRelease.path, { id });

/** A seat's claim at match start: the loadout and quest period it declares (stored unverified until slice 4). */
export const DECLARED = { loadout: { skin: 'plain', parts: ['headband:gold'], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily: '2026-11-19', weekly: '2026-11-16' } };
/** The join request of seat 1. */
export const joinBody = (over: Record<string, unknown> = {}) => ({ version: CANONICAL_VERSION, declared: DECLARED, ...over });
/** The ticket request a client would send for a recorded fixture: its rules, level, personality, initial frame and declared claim. */
export const request = (fx: ConformanceFixture) => ({
  version: CANONICAL_VERSION, declared: DECLARED, mode: fx.rules.mode, rules: { mode: fx.rules.mode, custom: fx.rules.custom, turbo: fx.rules.turbo, setsMode: fx.rules.setsMode, ...(fx.rules.run ? { run: fx.rules.run } : {}) },
  ...(fx.rules.level === undefined ? {} : { level: fx.rules.level }), ...(fx.rules.personality ? { personality: fx.rules.personality } : {}), ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }),
});
/**
 * Wall time an honest client needs for the recorded match plus a second (#1497): a local log is bounded by the time since its ticket
 * was issued (`allowedTicks`), so a test that issues a local ticket moves its clock this far before it submits the recorded log.
 */
export const matchMs = (fx: ConformanceFixture): number => Math.ceil(decodeFrames(fx.frames).length / tickHz({ ...fx.rules, mode: fx.rules.mode as StoredTicket['mode'], level: fx.rules.level ?? 1 }) * 1000) + 1_000;
export const checksumOf = (fx: ConformanceFixture): number => parseInt(fx.expected.checksum, 16) >>> 0;
export const logOf = (frames: ReturnType<typeof decodeFrames>) => ({ body: encodeInputBody(frames), length: frames.length });
export const submissionOf = (fx: ConformanceFixture) => ({ ...logOf(decodeFrames(fx.frames)), checksum: checksumOf(fx) });

/** Auth deps with a mailer that keeps the last login token, and permissive budgets. */
export function authDeps<S>(store: S, now?: () => number) {
  let token = '', signOutCode = '';
  return {
    token: () => token,
    /** The last mailed code of "sign out other devices" (#2649). */
    signOutCode: () => signOutCode,
    deps: {
      ...(now ? { now } : {}), hashSecret: hash, newSecret: () => randomBytes(32).toString('hex'), limits: { ...DEFAULT_LIMITS, requestsPerMinute: 1_000_000 },
      auth: {
        store,
        policy: loadAuthPolicy({ AUTH_SESSION_PER_SESSION: '10000', AUTH_SESSION_PER_IP: '10000', AUTH_REQUESTS_PER_IP: '1000', AUTH_REQUESTS_PER_ADDRESS: '100', AUTH_CONFIRM_PER_IP: '1000' }),
        mailer: { async sendLogin(_email: string, link: string) { token = link.split('=')[1]!.split('&')[0]!; }, async sendSignOutCode(_email: string, code: string) { signOutCode = code; } },
      },
    },
  };
}

export interface Account { headers: Record<string, string>; cookie: string; bearer: string }
/** Logs `name@example.com` in and registers a fresh device bearer. */
export async function login(app: Awaited<ReturnType<typeof buildApp>>, store: { createDevice(secretHash: string): Promise<unknown> }, token: () => string, name: string): Promise<Account> {
  const requested = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: `${name}@example.com` } });
  const confirmed = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: String(requested.headers['set-cookie']).split(';')[0] }, payload: { token: token() } });
  const bearer = randomBytes(24).toString('hex');
  await store.createDevice(hash(bearer));
  const cookie = String(confirmed.headers['set-cookie']).split(';')[0]!;
  return { cookie, bearer, headers: { origin, cookie, 'x-csrf-token': confirmed.json().csrfToken, authorization: `Bearer ${bearer}` } };
}
