import { describe, expect, it, vi } from 'vitest';
import { createReferralOffer } from '../../../src/app/referral-offer';
import type { AccountRequests } from '../../../src/app/account-request';
import { createReferralIntake } from '../../../src/app/referral';

const CODE = 'ABCD2345', OTHER = 'WXYZ6789', KEY = 'bv.referral.v1';

function memoryKv(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); } };
}

/** The offer over a real intake on a memory store; `sent` counts the pending PUTs the intake made. */
function setup(o: { code?: string | null; guest?: boolean; kept?: string; reply?: { name: string | null; gold: number } | null } = {}) {
  const kv = memoryKv(o.kept ? { [KEY]: JSON.stringify({ code: o.kept, at: 1 }) } : {});
  const sent: unknown[] = [];
  const api: Pick<AccountRequests, 'send'> = { send: (_route, opts) => { sent.push(opts?.body); return Promise.resolve({ kind: 'ok', status: 204, body: null }); } };
  const intake = createReferralIntake({ kv, key: KEY, api, now: () => 1000 });
  const read = vi.fn((_code: string) => Promise.resolve(o.reply === undefined ? { name: 'Sunny', gold: 200 } : o.reply));
  let guest = o.guest ?? true;
  const offer = createReferralOffer({ code: o.code === undefined ? CODE : o.code, intake, guest: () => guest, read });
  const changed = vi.fn();
  offer.subscribe(changed);
  return { kv, sent, read, offer, changed, signIn: () => { guest = false; } };
}

describe('createReferralOffer: the intake owns the kept code (#1826)', () => {
  it('asks the intake whether a code is kept: a kept code is flushed and the link asks nothing', async () => {
    const intake = { capture: vi.fn(() => true), flush: vi.fn(() => Promise.resolve('kept' as const)), pending: vi.fn(() => true) };
    const read = vi.fn((_code: string) => Promise.resolve({ name: 'Sunny', gold: 200 }));
    const offer = createReferralOffer({ code: CODE, intake, guest: () => true, read });
    await offer.start();
    expect(intake.pending).toHaveBeenCalled();
    expect(intake.flush).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(offer.offer).toBeNull();
  });

  it('a fake intake with no kept code lets the link ask', async () => {
    const intake = { capture: vi.fn(() => true), flush: vi.fn(() => Promise.resolve('none' as const)), pending: () => false };
    const offer = createReferralOffer({ code: CODE, intake, guest: () => true, read: () => Promise.resolve({ name: 'Sunny', gold: 200 }) });
    await offer.start();
    expect(offer.offer).toEqual({ name: 'Sunny', gold: 200 });
    offer.accept();
    expect(intake.capture).toHaveBeenCalledWith(CODE);
  });
});

describe('createReferralOffer: the code is stored only after a yes (#1806)', () => {
  it('a guest with a link code gets the offer; nothing is stored before the answer', async () => {
    const s = setup();
    await s.offer.start();
    expect(s.read).toHaveBeenCalledWith(CODE);
    expect(s.offer.offer).toEqual({ name: 'Sunny', gold: 200 });
    expect(s.changed).toHaveBeenCalled();
    expect(s.kv.m.size).toBe(0);
    expect(s.sent).toEqual([]);
  });

  it('accept stores the code, sends it and clears the offer', async () => {
    const s = setup();
    await s.offer.start();
    s.offer.accept();
    expect(s.offer.offer).toBeNull();
    await vi.waitFor(() => expect(s.sent).toEqual([{ code: CODE }]));
    // A sent code is dropped locally: the server owns it now.
    expect(s.kv.m.size).toBe(0);
  });

  it('accept keeps the code locally when it cannot be sent yet', async () => {
    const kv = memoryKv();
    const intake = createReferralIntake({ kv, key: KEY, api: null, now: () => 1000 });
    const offer = createReferralOffer({ code: CODE, intake, guest: () => true, read: () => Promise.resolve({ name: null, gold: 200 }) });
    await offer.start();
    expect(kv.m.size).toBe(0);
    offer.accept();
    expect(JSON.parse(kv.m.get(KEY)!)).toEqual({ code: CODE, at: 1000 });
  });

  it('decline clears the offer and stores nothing', async () => {
    const s = setup();
    await s.offer.start();
    s.offer.decline();
    expect(s.offer.offer).toBeNull();
    s.offer.accept();   // a late accept after the decline does nothing
    await Promise.resolve();
    expect(s.kv.m.size).toBe(0);
    expect(s.sent).toEqual([]);
  });

  it('no answer stores nothing', async () => {
    const s = setup();
    await s.offer.start();
    await new Promise(r => setTimeout(r, 0));
    expect(s.offer.offer).not.toBeNull();
    expect(s.kv.m.size).toBe(0);
    expect(s.sent).toEqual([]);
  });

  it('a signed-in player gets no invitation read and nothing is stored', async () => {
    const s = setup({ guest: false });
    await s.offer.start();
    expect(s.read).not.toHaveBeenCalled();
    expect(s.offer.offer).toBeNull();
    expect(s.kv.m.size).toBe(0);
  });

  it('a sign-in while the invitation is read drops the code', async () => {
    const s = setup();
    const started = s.offer.start();
    s.signIn();
    await started;
    expect(s.offer.offer).toBeNull();
    expect(s.kv.m.size).toBe(0);
  });

  it('an unknown code or a failed read gives no offer and stores nothing', async () => {
    const s = setup({ reply: null });
    await s.offer.start();
    expect(s.read).toHaveBeenCalledWith(CODE);
    expect(s.offer.offer).toBeNull();
    expect(s.changed).not.toHaveBeenCalled();
    expect(s.kv.m.size).toBe(0);
  });

  it('a code already kept is flushed as before and the link gives no offer', async () => {
    const s = setup({ kept: OTHER });
    await s.offer.start();
    expect(s.read).not.toHaveBeenCalled();
    expect(s.offer.offer).toBeNull();
    await vi.waitFor(() => expect(s.sent).toEqual([{ code: OTHER }]));
  });

  it('without a link code nothing is read; a second start reads nothing again', async () => {
    const none = setup({ code: null });
    await none.offer.start();
    expect(none.read).not.toHaveBeenCalled();
    const s = setup();
    await s.offer.start();
    s.offer.decline();
    await s.offer.start();
    expect(s.read).toHaveBeenCalledTimes(1);
    expect(s.offer.offer).toBeNull();
  });

  it('the nameless reply keeps a null name', async () => {
    const s = setup({ reply: { name: null, gold: 150 } });
    await s.offer.start();
    expect(s.offer.offer).toEqual({ name: null, gold: 150 });
  });
});
