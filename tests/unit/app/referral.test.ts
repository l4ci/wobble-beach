import { describe, expect, it } from 'vitest';
import { KEYS } from '../../../src/storage/keys';
import { isGuestKey } from '../../../src/storage/account-root';
import { parseLocalKey } from '../../../src/storage/doc-keys';
import type { AccountReply, AccountRequests } from '../../../src/app/account-request';
import { createReferralIntake, createReferrals, readPendingReferral, readReferralInvitation, takeReferralLink } from '../../../src/app/referral';
import { memoryAccount, replyOf as reply, type SentRequest } from './memory-account';

const CODE = 'ABCD2345', OTHER = 'WXYZ6789', KEY = 'bv.referral.v1';

/** A page address and the history it is rewritten through; `replaced` holds every URL passed to replaceState. */
function page(href: string) {
  const replaced: string[] = [];
  const loc = { href };
  const history = { state: { keep: 1 } as unknown, replaceState(state: unknown, _: string, url: string) { replaced.push(url); loc.href = new URL(url, loc.href).href; this.state = state; } };
  return { loc, history, replaced };
}

function memoryKv(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); } };
}

/** The shared account fake: `sent` holds each request with its path built from the route's params. */
function api(answer: (s: SentRequest) => AccountReply | Promise<AccountReply>) {
  const m = memoryAccount(answer);
  return { port: m.api, sent: m.requests };
}

describe('takeReferralLink', () => {
  it('returns a valid code and strips only `ref`, keeping `room`, other params and the hash', () => {
    const p = page(`https://wobble-beach.gg/?room=QWERTY&ref=${CODE}&x=1#/play/online`);
    expect(takeReferralLink(p.loc, p.history)).toBe(CODE);
    expect(p.replaced).toEqual(['https://wobble-beach.gg/?room=QWERTY&x=1#/play/online']);
    expect(p.history.state).toEqual({ keep: 1 });
  });
  it('accepts a lower-case code', () => {
    const p = page(`https://wobble-beach.gg/?ref=${CODE.toLowerCase()}`);
    expect(takeReferralLink(p.loc, p.history)).toBe(CODE);
    expect(p.loc.href).toBe('https://wobble-beach.gg/');
  });
  it('strips an invalid code too and returns null', () => {
    for (const bad of ['short', 'ABCD234O', 'ABCD23451', '']) {
      const p = page(`https://wobble-beach.gg/?ref=${bad}&room=QWERTY`);
      expect(takeReferralLink(p.loc, p.history), bad).toBeNull();
      expect(p.loc.href).toBe('https://wobble-beach.gg/?room=QWERTY');
    }
  });
  it('leaves an address without `ref` untouched', () => {
    const p = page('https://wobble-beach.gg/?room=QWERTY#/menu');
    expect(takeReferralLink(p.loc, p.history)).toBeNull();
    expect(p.replaced).toEqual([]);
  });
});

describe('the local key', () => {
  it('is one device-local key, never synced', () => {
    expect(KEYS.referral).toBe(KEY);
    expect(isGuestKey(KEYS.referral)).toBe(false);
    expect(parseLocalKey(KEYS.referral)).toBeNull();
  });
});

describe('referral intake', () => {
  const rig = (answer: (s: SentRequest) => AccountReply | Promise<AccountReply>, init: Record<string, string> = {}, withApi = true) => {
    const kv = memoryKv(init), a = api(answer);
    const intake = createReferralIntake({ kv, key: KEY, api: withApi ? a.port : null, now: () => 1234 });
    return { kv, sent: a.sent, intake };
  };

  it('keeps {code, at} under one key', () => {
    const r = rig(() => reply(204));
    expect(r.intake.capture(CODE)).toBe(true);
    expect(JSON.parse(r.kv.m.get(KEY)!)).toEqual({ code: CODE, at: 1234 });
    expect(readPendingReferral(r.kv, KEY)).toEqual({ code: CODE, at: 1234 });
  });
  it('the first stored code wins locally', () => {
    const r = rig(() => reply(204), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    expect(r.intake.capture(OTHER)).toBe(false);
    expect(readPendingReferral(r.kv, KEY)).toEqual({ code: CODE, at: 1 });
  });
  it('a broken stored value is replaced by the next code', () => {
    const r = rig(() => reply(204), { [KEY]: '{"code":"nope"}' });
    expect(readPendingReferral(r.kv, KEY)).toBeNull();
    expect(r.intake.capture(OTHER)).toBe(true);
    expect(readPendingReferral(r.kv, KEY)).toEqual({ code: OTHER, at: 1234 });
  });
  it('pending tells whether a valid code is kept, without exposing the store (#1826)', () => {
    expect(rig(() => reply(204)).intake.pending()).toBe(false);
    expect(rig(() => reply(204), { [KEY]: '{"code":"nope"}' }).intake.pending()).toBe(false);
    const r = rig(() => reply(204));
    r.intake.capture(CODE);
    expect(r.intake.pending()).toBe(true);
    const throwing = { get: () => { throw new Error('denied'); }, set: () => {}, remove: () => {} };
    expect(createReferralIntake({ kv: throwing, key: KEY, api: null, now: () => 1 }).pending()).toBe(false);
  });
  it('a null code stores nothing; a failing store never throws', () => {
    const r = rig(() => reply(204));
    expect(r.intake.capture(null)).toBe(false);
    expect(r.kv.m.size).toBe(0);
    const throwing = { get: () => { throw new Error('denied'); }, set: () => { throw new Error('full'); }, remove: () => { throw new Error('denied'); } };
    const intake = createReferralIntake({ kv: throwing, key: KEY, api: null, now: () => 1 });
    expect(intake.capture(CODE)).toBe(false);
    expect(readPendingReferral(throwing, KEY)).toBeNull();
  });

  it('sends the code with the device key alone and drops it on 204', async () => {
    const r = rig(() => reply(204, null), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    expect(await r.intake.flush()).toBe('sent');
    expect(r.sent).toEqual([{ method: 'PUT', path: '/v4/referral/pending', body: { code: CODE }, auth: { session: 'none', device: 'required' } }]);
    expect(r.kv.m.has(KEY)).toBe(false);
  });
  it('drops the code on 409 not-a-guest', async () => {
    const r = rig(() => reply(409, { error: 'not-a-guest' }), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    expect(await r.intake.flush()).toBe('dropped');
    expect(r.kv.m.has(KEY)).toBe(false);
  });
  it('drops a code the server refuses as invalid (400)', async () => {
    const r = rig(() => reply(400, { error: 'invalid-referral' }), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    expect(await r.intake.flush()).toBe('dropped');
    expect(r.kv.m.has(KEY)).toBe(false);
  });
  it.each<[string, AccountReply]>([
    ['a network error', reply(0)],
    ['a server error', reply(503)],
    ['an unknown device (401)', reply(401, { error: 'unknown-device' })],
    ['rate limiting', reply(429)],
    ['a 409 of another kind', reply(409, { error: 'other' })],
    ['no device key yet', { kind: 'signed-out' }],
  ])('keeps the code for the next try after %s', async (_, answer) => {
    const r = rig(() => answer, { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    expect(await r.intake.flush()).toBe('kept');
    expect(readPendingReferral(r.kv, KEY)).toEqual({ code: CODE, at: 1 });
  });
  it('sends nothing without a stored code or without an account API', async () => {
    const none = rig(() => reply(204));
    expect(await none.intake.flush()).toBe('none');
    expect(none.sent).toEqual([]);
    const noApi = rig(() => reply(204), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) }, false);
    expect(await noApi.intake.flush()).toBe('kept');
    expect(noApi.kv.m.has(KEY)).toBe(true);
  });
  it('a flush while one is in flight joins it instead of sending twice', async () => {
    let release!: (r: AccountReply) => void;
    const r = rig(() => new Promise<AccountReply>(res => { release = res; }), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    const a = r.intake.flush(), b = r.intake.flush();
    await Promise.resolve(); release(reply(204));
    expect(await a).toBe('sent'); expect(await b).toBe('sent');
    expect(r.sent).toHaveLength(1);
  });
  it('a code captured while the send is in flight survives a 204 for the older code', async () => {
    let release!: (r: AccountReply) => void;
    const r = rig(() => new Promise<AccountReply>(res => { release = res; }), { [KEY]: JSON.stringify({ code: CODE, at: 1 }) });
    const flush = r.intake.flush();
    await Promise.resolve();
    r.kv.m.set(KEY, JSON.stringify({ code: OTHER, at: 2 })); // e.g. another tab
    release(reply(204));
    expect(await flush).toBe('sent');
    expect(readPendingReferral(r.kv, KEY)).toEqual({ code: OTHER, at: 2 });
  });
});

describe('referrals of the signed-in account', () => {
  const body = { code: CODE, link: `https://wobble-beach.gg/?ref=${CODE}`, unseen: 1, rows: [{ name: 'Ada', invitedAt: 5, games: 3, needed: 3, paid: true }] };

  it('reads GET /v4/account/referrals and checks the reply', async () => {
    const a = api(() => reply(200, body));
    const refs = createReferrals({ api: a.port, paid: () => {} });
    expect(await refs.read()).toEqual(body);
    expect(a.sent).toEqual([{ method: 'GET', path: '/v4/account/referrals', body: null }]);
  });
  it('reads null for a refused, failed or invalid reply, and without an API', async () => {
    for (const r of [reply(401), reply(0), reply(503), reply(200, { ...body, code: 'bad' }), { kind: 'signed-out' } as AccountReply]) {
      expect(await createReferrals({ api: api(() => r).port, paid: () => {} }).read()).toBeNull();
    }
    expect(await createReferrals({ api: null, paid: () => {} }).read()).toBeNull();
  });
  it('POST seen marks the payouts seen and re-reads the economy once it succeeded', async () => {
    let paid = 0;
    const a = api(() => reply(204, null));
    const refs = createReferrals({ api: a.port, paid: () => { paid++; } });
    expect(await refs.seen()).toBe(true);
    expect(a.sent).toEqual([{ method: 'POST', path: '/v4/account/referrals/seen', body: null }]);
    expect(paid).toBe(1);
  });
  it('a failed seen re-reads nothing', async () => {
    let paid = 0;
    for (const r of [reply(0), reply(401), { kind: 'signed-out' } as AccountReply]) {
      expect(await createReferrals({ api: api(() => r).port, paid: () => { paid++; } }).seen()).toBe(false);
    }
    expect(await createReferrals({ api: null, paid: () => { paid++; } }).seen()).toBe(false);
    expect(paid).toBe(0);
  });
});

describe('1806 readReferralInvitation', () => {
  it('reads GET /v4/referral/invitation/:code with neither session nor device and checks the reply', async () => {
    for (const body of [{ name: 'Ines', gold: 350 }, { name: null, gold: 200 }]) {
      const a = api(() => reply(200, body));
      expect(await readReferralInvitation(a.port, CODE)).toEqual(body);
      expect(a.sent).toEqual([{ method: 'GET', path: `/v4/referral/invitation/${CODE}`, body: null, auth: { session: 'none', device: 'if-held' } }]);
    }
  });
  it('reads null for a refused, failed or invalid reply, and without an API', async () => {
    const invalid = [{ name: '', gold: 200 }, { name: 'Ines', gold: 0 }, { name: 'Ines' }, { gold: 200 }, null];
    for (const r of [reply(404, { error: 'unknown-referral' }), reply(409, { error: 'not-a-guest' }), reply(409, { error: 'kept' }), reply(0), reply(503), ...invalid.map(b => reply(200, b)), { kind: 'signed-out' } as AccountReply]) {
      expect(await readReferralInvitation(api(() => r).port, CODE), JSON.stringify(r)).toBeNull();
    }
    expect(await readReferralInvitation(null, CODE)).toBeNull();
  });
  it('never throws: a rejected send reads null', async () => {
    const port: Pick<AccountRequests, 'send'> = { send: () => Promise.reject(new Error('network')) };
    expect(await readReferralInvitation(port, CODE)).toBeNull();
  });
});
