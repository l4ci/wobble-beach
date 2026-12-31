import { ROUTES, type PushState } from '@wobble/shared';
import { isCompleteLang } from '@wobble/shared/languages';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { commandAdmission, type CommandBudget } from '../http/command-admission';
import type { Push } from '../push';
import { loadAuthPolicy } from '../auth-config';
import { isQuiet } from '../push';
import { normalizeEndpoint, validPushKeys } from '../web-push';

/** Per-account budgets of the push routes: saves and deletes, reads, and test messages. */
export const PUSH_COMMANDS_PER_MINUTE = 20, PUSH_COMMANDS_PER_HOUR = 200;
export const PUSH_READS_PER_MINUTE = 30, PUSH_READS_PER_HOUR = 600;
export const PUSH_TESTS_PER_MINUTE = 3, PUSH_TESTS_PER_HOUR = 20;

const validZone = (zone: string): boolean => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; } };

/**
 * Messages to a closed game (#3210), for the signed-in player only: admission first, as for friends. The address of a push
 * service reaches no log (`quietErrors`, and it travels in the body, never in the path).
 */
export function pushRoutes(app: FastifyInstance, deps: DepsOf<'auth' | 'hashSecret', 'accounts' | 'push'>, deviceOf: (req: FastifyRequest) => Promise<string | null>, push: Push, keepRoom: (seat: string, accountId: string) => void): void {
  const store = deps.store.push;
  const admit = commandAdmission(app, deps, deviceOf);
  const idleMs = (deps.auth?.policy ?? loadAuthPolicy({})).idleMs;
  const command: CommandBudget = { family: 'n:c', perMinute: PUSH_COMMANDS_PER_MINUTE, perHour: PUSH_COMMANDS_PER_HOUR };
  const read: CommandBudget = { family: 'n:r', perMinute: PUSH_READS_PER_MINUTE, perHour: PUSH_READS_PER_HOUR };
  const test: CommandBudget = { family: 'n:t', perMinute: PUSH_TESTS_PER_MINUTE, perHour: PUSH_TESTS_PER_HOUR };
  const options = { bodyLimit: 2048, config: { rateLimit: false as const, surface: 'board' as const, quietErrors: true } };
  const invalid = { error: 'invalid-subscription' }, off = { error: 'push-off' };

  app.get(ROUTES.pushState.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, read);
    if (!push.enabled) return { on: false } satisfies PushState;
    const mine = (await store.list(proof.accountId)).filter(r => r.sessionHash === proof.sessionHash).sort((a, b) => b.usedAt - a.usedAt)[0];
    return { on: true, key: push.publicKey!, ...(mine ? { subscription: mine.settings } : {}) } satisfies PushState;
  });
  app.put(ROUTES.pushSave.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, command);
    if (!push.enabled) return reply.code(503).send(off);
    const body = req.body;
    const endpoint = ROUTES.pushSave.req(body) ? normalizeEndpoint(body.endpoint) : null;
    if (!ROUTES.pushSave.req(body) || endpoint === null || !validPushKeys(body.p256dh, body.auth) || !isCompleteLang(body.lang) || !validZone(body.timeZone)) return reply.code(400).send(invalid);
    const saved = await store.save(proof.accountId, proof.sessionHash, { ...body, endpoint }, app.now());
    // A sign-out ends the session first and then deletes the rows: a save that ran beside it takes its row back.
    if (saved !== 'no-account' && deps.auth && !(await deps.auth.store.session(proof.sessionHash, app.now(), idleMs, app.now, false))) {
      await store.remove(proof.accountId, endpoint, proof.sessionHash);
      return reply.code(401).send({ error: 'unauthorized' });
    }
    return saved === 'no-account' ? reply.code(401).send({ error: 'unauthorized' }) : saved;
  });
  app.delete(ROUTES.pushDelete.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, command);
    if (!ROUTES.pushDelete.req(req.body)) return reply.code(400).send(invalid);
    const endpoint = normalizeEndpoint(req.body.endpoint);
    if (endpoint === null) return reply.code(400).send(invalid);
    await store.remove(proof.accountId, endpoint);
    return reply.code(204).send();
  });
  app.post(ROUTES.pushTest.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, test);
    if (!push.enabled) return reply.code(503).send(off);
    const body = req.body;
    if (!ROUTES.pushTest.req(body)) return reply.code(400).send(invalid);
    const endpoint = normalizeEndpoint(body.endpoint);
    if (endpoint === null) return reply.code(400).send(invalid);
    const row = (await store.list(proof.accountId)).find(r => r.endpoint === endpoint);
    if (!row) return reply.code(404).send({ error: 'not-found' });
    push.test(row);
    return reply.code(204).send();
  });
  app.post(ROUTES.pushHosting.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, command);
    if (!ROUTES.pushHosting.req(req.body)) return reply.code(400).send(invalid);
    push.hosting(req.body.seat, proof.accountId);
    // A room waits for its host only when a message can tell them that somebody came.
    if (push.enabled && (await store.list(proof.accountId)).some(r => r.settings.enabled && r.settings.types.ready && !(r.settings.quiet && isQuiet(r.timeZone, app.now())))) keepRoom(req.body.seat, proof.accountId);
    return reply.code(204).send();
  });
}
