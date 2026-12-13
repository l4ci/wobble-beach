import { ROUTES, UNKNOWN_DEVICE, isReferralCode, type ReferralInvitationReply, type ReferralsReply } from '@wobble/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { loadAuthPolicy } from '../auth-config';
import { AuthError, authenticate } from '../http/auth';

/**
 * Invite friends (#1703). A guest device keeps the code of an invite link (device key only); the signed-in account reads its
 * code, link and invited players (session and device) and marks its paid referrals as seen. Replies are built field by field, so
 * no account id or e-mail of an invitee can leak.
 */
export function referralRoutes(app: FastifyInstance, deps: DepsOf<'auth' | 'hashSecret', 'accounts' | 'referrals'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const store = deps.store.referrals;
  const origin = (deps.auth?.policy ?? loadAuthPolicy({})).origin;
  // The guest route uses the plugin's shared per-device budget (see app.ts); the account routes are charged per session by
  // `requireSession`, like the board entry.
  const account = { bodyLimit: 1024, config: { rateLimit: false as const } };
  const noStore = (reply: FastifyReply): void => { reply.header('Cache-Control', 'no-store'); };

  app.put(ROUTES.referralPending.path, { bodyLimit: 1024 }, async (req, reply) => {
    noStore(reply);
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    if (!ROUTES.referralPending.req(req.body)) return reply.code(400).send({ error: 'invalid-referral' });
    const outcome = await store.setPending(device, req.body.code, app.now());
    if (outcome === 'not-a-guest') return reply.code(409).send({ error: 'not-a-guest' });
    if (outcome === 'unknown-device') throw new AuthError(401, UNKNOWN_DEVICE); // the device expired between lookup and write
    // `stored`, `kept` (first code wins) and `unknown-code` (nothing stored) read alike: the client drops its copy.
    return reply.code(204).send();
  });

  // The invite question of a `?ref=` link (#1806): public (the code is in the link), on the shared per-IP/device budget.
  app.get<{ Params: { code: string } }>(ROUTES.referralInvitation.path, async (req, reply) => {
    noStore(reply);
    const code = req.params.code;
    // The device is optional: absent or unknown reads as none, never 401.
    const found = isReferralCode(code) ? await store.invitation(code, await deviceOf(req), app.now()) : null;
    if (!found) return reply.code(404).send({ error: 'unknown-referral' });
    if (typeof found === 'string') return reply.code(409).send({ error: found });
    const out: ReferralInvitationReply = { name: found.name, gold: found.gold };
    return out;
  });

  app.get(ROUTES.accountReferrals.path, account, async (req, reply) => {
    noStore(reply);
    const { proof } = await authenticate(app, req, deps, deviceOf);
    const [code, views] = await Promise.all([store.code(proof.accountId), store.list(proof.accountId)]);
    const out: ReferralsReply = {
      code, link: `${origin}/?ref=${code}`, unseen: views.filter(v => v.paid && !v.seen).length,
      rows: views.map(v => ({ name: v.name, invitedAt: v.invitedAt, games: v.games, needed: v.needed, paid: v.paid })),
    };
    return out;
  });

  app.post(ROUTES.accountReferralsSeen.path, account, async (req, reply) => {
    noStore(reply);
    const { proof } = await authenticate(app, req, deps, deviceOf);
    await store.markSeen(proof.accountId, app.now());
    return reply.code(204).send();
  });
}
