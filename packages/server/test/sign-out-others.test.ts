import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@wobble/shared';
import { loadAuthPolicy } from '../src/auth-config';
import { memoryWorld } from '../src/memory-world';
import { CloudUnavailableError } from '../src/store';
import { testApp } from './test-app';

// Sign out other devices (#2649) through the real routes: guard, budgets, mail double and memory store.
const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

interface Session { cookie: string; csrfToken: string }
async function fixture(overrides: Record<string, string> = {}) {
  let time = 1000, code = 100_000, failMail: Error | false = false;
  const links: string[] = [], codes: { email: string; code: string; lang?: string }[] = [];
  const { store, auth: authStore } = memoryWorld();
  const app = await testApp({ store, hashSecret: hash, newSecret: () => randomBytes(32).toString('base64url'), now: () => time, auth: {
    store: authStore, policy: loadAuthPolicy({ AUTH_REQUESTS_PER_ADDRESS: '20', AUTH_REQUESTS_PER_IP: '30', ...overrides }), newCode: () => String(code++),
    mailer: {
      async sendLogin(_email, link) { if (failMail) throw failMail; links.push(link); },
      async sendSignOutCode(email, sent, lang) { if (failMail) throw failMail; codes.push({ email, code: sent, ...(lang ? { lang } : {}) }); },
    },
  } });
  closers.push(() => app.close());
  const signIn = async (email = 'player@example.com'): Promise<Session> => {
    const sent = await app.inject({ method: 'POST', url: ROUTES.accountLogin.path, headers: { origin }, payload: { email } });
    const token = decodeURIComponent(links.at(-1)!.split('=')[1]!.split('&')[0]!);
    const res = await app.inject({ method: 'POST', url: ROUTES.accountConfirm.path, headers: { origin, 'x-wobble-confirm': '1', cookie: String(sent.headers['set-cookie']).split(';')[0]! }, payload: { token } });
    return { cookie: [res.headers['set-cookie']].flat().map(String).find(c => c.startsWith('wobble_session='))!.split(';')[0]!, csrfToken: res.json<{ csrfToken: string }>().csrfToken };
  };
  const post = (path: string, s: Session, payload?: unknown, headers: Record<string, string | undefined> = {}) =>
    app.inject({ method: 'POST', url: path, headers: Object.fromEntries(Object.entries({ origin, cookie: s.cookie, 'x-csrf-token': s.csrfToken, ...headers }).filter(([, v]) => v !== undefined)), ...(payload === undefined ? {} : { payload: payload as object }) });
  const ask = (s: Session, payload: unknown = { lang: 'de' }, headers = {}) => post(ROUTES.accountLogoutOthersCode.path, s, payload, headers);
  const confirm = (s: Session, sent: unknown, headers = {}) => post(ROUTES.accountLogoutOthers.path, s, { code: sent, confirm: true }, headers);
  const alive = async (s: Session) => (await app.inject({ url: ROUTES.accountSession.path, headers: { cookie: s.cookie } })).statusCode === 200;
  return { app, authStore, codes, signIn, post, ask, confirm, alive, advance: (ms: number) => { time += ms; }, failMail: (on: boolean | Error) => { failMail = on === true ? new Error('smtp') : on; } };
}

describe('2649 sign out other devices', () => {
  it('mails a code to the account in the shown language, changes nothing until the confirmation, then ends the other sessions', async () => {
    const f = await fixture();
    const here = await f.signIn(), lost = await f.signIn(), stranger = await f.signIn('other@example.com');
    const sent = await f.ask(here);
    expect([sent.statusCode, sent.json(), sent.headers['cache-control']]).toEqual([202, { status: 'sent' }, 'no-store']);
    expect(f.codes).toEqual([{ email: 'player@example.com', code: expect.stringMatching(/^\d{6}$/), lang: 'de' }]);
    expect(await f.alive(lost)).toBe(true);
    const done = await f.confirm(here, f.codes[0]!.code);
    expect(done.statusCode).toBe(204);
    expect(done.headers['set-cookie']).toBeUndefined();
    expect([await f.alive(here), await f.alive(lost), await f.alive(stranger)]).toEqual([true, false, true]);
    // The next authenticated write of the lost device is refused too, and it can sign in afresh.
    expect((await f.post(ROUTES.accountHeartbeat.path, lost)).statusCode).toBe(401);
    expect(await f.alive(await f.signIn())).toBe(true);
  });

  it('answers a repeated confirmation as success and keeps a device that signed in between', async () => {
    const f = await fixture();
    const here = await f.signIn(); await f.signIn(); await f.ask(here);
    const { code } = f.codes[0]!;
    expect((await f.confirm(here, code)).statusCode).toBe(204);
    const later = await f.signIn();
    expect((await f.confirm(here, code)).statusCode).toBe(204);
    expect(await f.alive(later)).toBe(true);
  });

  it('refuses a wrong, expired, foreign and locked code with a status that never reads as a lost session', async () => {
    const f = await fixture({ AUTH_LOGIN_CODE_ATTEMPTS: '2' });
    const here = await f.signIn(), lost = await f.signIn();
    const none = await f.confirm(here, '000000');
    expect([none.statusCode, none.json()]).toEqual([403, { error: 'code-expired' }]);
    await f.ask(here);
    const foreign = await f.confirm(lost, f.codes[0]!.code);
    expect([foreign.statusCode, foreign.json()]).toEqual([403, { error: 'code-expired' }]);
    const wrong = await f.confirm(here, '000000');
    expect([wrong.statusCode, wrong.json()]).toEqual([403, { error: 'wrong-code' }]);
    expect((await f.confirm(here, '000000')).json()).toEqual({ error: 'too-many-attempts' });
    const locked = await f.confirm(here, f.codes[0]!.code);
    expect([locked.statusCode, locked.json()]).toEqual([429, { error: 'too-many-attempts' }]);
    await f.ask(here); f.advance(15 * 60_000);
    expect((await f.confirm(here, f.codes[1]!.code)).json()).toEqual({ error: 'code-expired' });
    expect([await f.alive(here), await f.alive(lost)]).toEqual([true, true]);
  });

  it('needs a live session, the origin, the CSRF token and an explicit confirmation', async () => {
    const f = await fixture();
    const here = await f.signIn(), lost = await f.signIn(); await f.ask(here);
    const { code } = f.codes[0]!;
    for (const [send, body] of [[f.ask, {}], [f.confirm, code]] as const) {
      expect((await send(here, body, { origin: 'https://evil.example' })).json()).toEqual({ error: 'origin' });
      expect((await send(here, body, { 'x-csrf-token': lost.csrfToken })).json()).toEqual({ error: 'csrf' });
      expect((await send(here, body, { cookie: undefined })).statusCode).toBe(401);
    }
    for (const payload of [{ code }, { code, confirm: false }, { code, confirm: 'true' }, { code, confirm: true, extra: 1 }, undefined]) {
      const res = await f.post(ROUTES.accountLogoutOthers.path, here, payload);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'confirmation-required' }]);
    }
    for (const bad of ['12345', '1234567', 123456, null]) expect((await f.confirm(here, bad)).json()).toEqual({ error: 'code' });
    expect((await f.ask(here, { lang: 'de', email: 'evil@example.com' })).statusCode).toBe(400);
    expect(f.codes).toHaveLength(1);
    expect(await f.alive(lost)).toBe(true);
    // None of these refusals used an attempt.
    expect((await f.confirm(here, code)).statusCode).toBe(204);
  });

  it('shares the mail limits with sign-in and deletion mails, and the confirm budget per IP', async () => {
    const f = await fixture({ AUTH_REQUESTS_PER_ADDRESS: '3', AUTH_CONFIRM_PER_IP: '4' });
    const here = await f.signIn();          // one mail, one confirm
    expect((await f.ask(here)).statusCode).toBe(202);
    expect((await f.ask(here)).statusCode).toBe(202);
    const mails = await f.ask(here);
    expect([mails.statusCode, mails.json(), mails.headers['retry-after']]).toEqual([429, { error: 'rate-limit' }, '60']);
    expect(f.codes).toHaveLength(2);
    for (let i = 0; i < 3; i++) expect((await f.confirm(here, '000000')).statusCode).toBe(403);
    const limited = await f.confirm(here, f.codes[1]!.code);
    expect([limited.statusCode, limited.json()]).toEqual([429, { error: 'rate-limit' }]);
  });

  it('reports a failed mail and an unavailable store as 503 without ending a session', async () => {
    const f = await fixture();
    const here = await f.signIn(), lost = await f.signIn();
    f.failMail(true);
    const failed = await f.ask(here);
    expect([failed.statusCode, failed.json()]).toEqual([503, { error: 'account-unavailable' }]);
    f.failMail(false); await f.ask(here);
    const store = vi.spyOn(f.authStore, 'signOutOthers').mockRejectedValueOnce(new CloudUnavailableError());
    expect((await f.confirm(here, f.codes[0]!.code)).statusCode).toBe(503);
    store.mockRestore();
    expect(await f.alive(lost)).toBe(true);
    expect((await f.confirm(here, f.codes[0]!.code)).statusCode).toBe(204);
  });

  it('cannot be used by the sign-in routes, and a sign-in code cannot confirm it', async () => {
    const f = await fixture();
    const here = await f.signIn(), lost = await f.signIn(); await f.ask(here);
    const { code } = f.codes[0]!, secret = here.cookie.split('=')[1]!;
    for (const bound of [secret, hash(secret), `sign-out-others:${hash(secret)}`]) {
      const res = await f.app.inject({ method: 'POST', url: ROUTES.accountLoginCode.path, headers: { origin, cookie: `__Secure-wobble_login=${bound}` }, payload: { code } });
      expect([res.statusCode, res.json()]).toEqual([401, { error: 'expired' }]);
      const link = await f.app.inject({ method: 'POST', url: ROUTES.accountConfirm.path, headers: { origin, 'x-wobble-confirm': '1', cookie: `__Secure-wobble_login=${bound}` }, payload: { token: bound } });
      expect([link.statusCode, link.json()]).toEqual([401, { error: 'invalid-link' }]);
    }
    await f.app.inject({ method: 'POST', url: ROUTES.accountLogin.path, headers: { origin }, payload: { email: 'player@example.com' } });
    // The fixture's codes count up, so the sign-in code of that mail is one above this one.
    expect((await f.confirm(here, String(Number(code) + 1))).json()).toEqual({ error: 'wrong-code' });
    expect(await f.alive(lost)).toBe(true);
  });

  it('leaves ordinary sign-out as it was: it ends the presenting session only', async () => {
    const f = await fixture();
    const here = await f.signIn(), other = await f.signIn();
    expect((await f.post(ROUTES.accountLogout.path, here)).statusCode).toBe(204);
    expect([await f.alive(here), await f.alive(other)]).toEqual([false, true]);
  });
});

describe('3155 a mail that does not go out leaves a log line', () => {
  it('names the reason for the sign-in mail and the sign-out code, never the address or the code', async () => {
    const f = await fixture();
    const here = await f.signIn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    f.failMail(Object.assign(new Error('550 <player@example.com> unknown'), { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' }));
    const sent = await f.app.inject({ method: 'POST', url: ROUTES.accountLogin.path, headers: { origin }, payload: { email: 'player@example.com' } });
    expect(sent.statusCode).toBe(503);
    expect((await f.ask(here)).statusCode).toBe(503);
    expect(log.mock.calls).toEqual([
      ['mail send failed (sign-in): Error [EENVELOPE] smtp=550 command=RCPT TO'],
      ['mail send failed (sign-out-others): Error [EENVELOPE] smtp=550 command=RCPT TO'],
    ]);
    log.mockRestore();
  });
});
