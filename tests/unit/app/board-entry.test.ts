import { describe, expect, it } from 'vitest';
import { createBoardEntry } from '../../../src/app/board-entry';
import type { Profile } from '../../../src/config/types';
import type { AccountSession } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf, type SentRequest } from './memory-account';

const session: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
/** What every fixture profile wears (#2325 T2): the free look. */
const LOOK = { skin: 'bumps', parts: [] as string[], color: 'Orange', ball: 'ball:logo' };
const profile = (id: string, name: string, country = 'DE'): Profile => ({ id, name, country, skin: { id: 'bumps', parts: [] }, color: 'Orange', ball: 'ball:logo' } as unknown as Profile);
type Look = typeof LOOK;
type Entry = { profileId: string | null; name: string | null; country: string | null; chosen: boolean; hidden: boolean; visibility?: 'public' | 'private'; countryChangeAt: number | null; look?: Look | null };

/** A fake account API: one stored entry, the visibility owned by the server, requests recorded. */
/** `lock`: the server refuses every country change with 409 country-locked and this date (#1699). `trim`: what the server keeps of a published look (ownership, #2325 T2). */
function rig(opts: { signedIn?: boolean; scope?: string | null; profiles?: Profile[]; stored?: Entry; refuse?: (body: Record<string, unknown>) => boolean; lock?: number; trim?: (look: Look) => Look } = {}) {
  const profiles = opts.profiles ?? [profile('p1', 'Ada'), profile('p2', 'Bo')];
  const st = { session: opts.signedIn === false ? null : session, scope: opts.scope === undefined ? 'a-1' : opts.scope, profiles, active: profiles[0] as Profile | null };
  const server: Entry = opts.stored ?? { profileId: null, name: null, country: null, chosen: false, hidden: false, visibility: 'public', countryChangeAt: null };
  const gate: { hold: Promise<void> | null } = { hold: null };
  const { api, requests } = memoryAccount(async ({ method, path, body }) => {
    if (gate.hold && method === 'PUT' && !path.endsWith('/visibility')) await gate.hold;
    if (method === 'PUT' && path.endsWith('/visibility')) Object.assign(server, { visibility: body!.visibility, hidden: body!.visibility === 'private' });
    else if (method === 'PUT') {
      if (opts.refuse?.(body!)) return replyOf(400);
      if (opts.lock !== undefined && server.country !== null && body!.country !== server.country) return replyOf(409, { error: 'country-locked', countryChangeAt: opts.lock });
      const look = (body!.look as Look | undefined) ?? null;
      Object.assign(server, { profileId: body!.profileId, name: String(body!.name).trim(), country: body!.country, chosen: body!.chosen, look: look && (opts.trim ? opts.trim(look) : look) });
    }
    return replyOf(200, { ...server });
  }, () => !!st.session);
  let changes = 0;
  const locks: number[] = [];
  const svc = createBoardEntry({
    api, session: () => st.session, scope: () => st.scope,
    profiles: () => st.profiles, active: () => st.active, changed: () => { changes++; },
    countryLocked: at => { locks.push(at); },
  });
  svc.connect(st.session);
  const puts = (): SentRequest[] => requests.filter(r => r.method === 'PUT' && r.path === '/account/board-entry');
  return { svc, st, server, requests, puts, gate, locks, changes: () => changes };
}

describe('board entry service', () => {
  it('starts signed in: reads once and publishes the active profile once', async () => {
    const r = rig();
    await r.svc.sync();
    expect(r.requests.filter(q => q.method === 'GET')).toHaveLength(1);
    expect(r.puts()).toHaveLength(1);
    expect(r.puts()[0].body).toEqual({ profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, look: LOOK });
    expect(r.svc.view()).toMatchObject({ status: 'ready', boardProfileId: 'p1' });
    expect(r.changes()).toBeGreaterThan(0);
  });
  it('2365 knows the own public id of the board profile from the server reply, and forgets it on an identity change', async () => {
    const id = 'AbCdEfGhIjKlMnOpQrSt_-';
    const r = rig();
    expect(r.svc.publicIdOf('p1')).toBeNull();
    Object.assign(r.server, { publicId: id });
    await r.svc.sync();
    expect(r.svc.publicIdOf('p1')).toBe(id);
    expect(r.svc.publicIdOf('p2')).toBeNull();
    r.svc.connect(null);
    expect(r.svc.publicIdOf('p1')).toBeNull();
  });

  it('a guest requests nothing and shows off', async () => {
    const r = rig({ signedIn: false });
    await r.svc.sync();
    expect(r.requests).toEqual([]);
    expect(r.svc.view().status).toBe('off');
  });
  it('requests nothing while the account collection is not in place (scope differs)', async () => {
    const r = rig({ scope: 'guest-device' });
    await r.svc.sync();
    expect(r.requests).toEqual([]);
    expect(r.svc.view().status).toBe('off');
    r.st.scope = 'a-1';
    await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
  });
  it('a second sync with equal values publishes nothing and reads nothing again', async () => {
    const r = rig();
    await r.svc.sync(); await r.svc.sync();
    expect(r.requests).toHaveLength(2);
  });
  it('a rename of the active profile publishes once with the new name', async () => {
    const r = rig();
    await r.svc.sync();
    r.st.active!.name = 'Eve';
    await r.svc.sync();
    expect(r.puts()).toHaveLength(2);
    expect(r.puts()[1].body).toMatchObject({ name: 'Eve' });
  });
  it('a rename during an in-flight publish ends with exactly one more publish with the latest name', async () => {
    const r = rig();
    let release!: () => void;
    r.gate.hold = new Promise<void>(res => { release = res; });
    const first = r.svc.sync();
    await new Promise(res => setTimeout(res, 0));
    r.st.active!.name = 'Eve'; void r.svc.sync();
    r.st.active!.name = 'Eva'; void r.svc.sync();
    r.gate.hold = null; release();
    await first;
    await r.svc.sync();
    expect(r.puts().map(p => p.body!.name)).toEqual(['Ada', 'Eva']);
  });
  it('a 400 is not resent for the same value', async () => {
    const r = rig({ refuse: () => true });
    await r.svc.sync(); await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    r.st.active!.name = 'Other';
    await r.svc.sync();
    expect(r.puts()).toHaveLength(2);
  });
  it('1699 a 409 country-locked keeps the confirmed entry, shows the date and is not resent', async () => {
    const stored: Entry = { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: LOOK };
    const r = rig({ stored: { ...stored }, profiles: [profile('p1', 'Ada', 'FR')], lock: 5_000 });
    await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.server).toEqual(stored);
    expect(r.svc.view()).toMatchObject({ status: 'ready', countryChangeAt: 5_000 });
  });
  it('1699 switching the active board profile to another country while locked announces the date once', async () => {
    const stored: Entry = { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: LOOK };
    const r = rig({ stored: { ...stored }, profiles: [profile('p1', 'Ada'), profile('p2', 'Bo', 'FR')], lock: 5_000 });
    await r.svc.sync();
    expect(r.locks).toEqual([]);
    r.st.active = r.st.profiles[1]!;
    await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.locks).toEqual([5_000]);
    expect(r.server).toEqual(stored);
  });
  it('1699 choosing a board profile of another country while locked sends one request and rejects with the date', async () => {
    const stored: Entry = { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: LOOK };
    const r = rig({ stored: { ...stored }, profiles: [profile('p1', 'Ada'), profile('p2', 'Bo', 'FR')], lock: 5_000 });
    await r.svc.sync();
    await expect(r.svc.choose('p2')).rejects.toMatchObject({ countryChangeAt: 5_000 });
    expect(r.puts()).toHaveLength(1);
    // The rejection carries the date to the screen's toast; the sync announcement does not fire a second one.
    expect(r.locks).toEqual([]);
    expect(r.server).toEqual(stored);
    expect(r.svc.view()).toMatchObject({ status: 'ready', saving: false, countryChangeAt: 5_000 });
  });
  it('device B reads Private from the server and publishes never carry the visibility', async () => {
    const r = rig({ stored: { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: true, visibility: 'private', countryChangeAt: null, look: LOOK } });
    await r.svc.sync();
    expect(r.svc.view().visibility).toBe('private');
    r.st.active!.name = 'Eve';
    await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.puts()[0].body).not.toHaveProperty('hidden');
    expect(r.puts()[0].body).not.toHaveProperty('visibility');
    expect(r.svc.view().visibility).toBe('private');
  });
  it.each([[true, 'private'], [false, 'public']] as const)('reads a reply without visibility from a server before #2325 T3 (hidden %s) as %s', async (hidden, visibility) => {
    const r = rig({ stored: { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden, countryChangeAt: null, look: LOOK } });
    await r.svc.sync();
    expect(r.svc.view()).toMatchObject({ status: 'ready', visibility });
  });
  it('setVisibility writes the visibility route and updates the view; a failure keeps the old value and rejects', async () => {
    const r = rig();
    await r.svc.sync();
    await r.svc.setVisibility('private');
    expect(r.requests.at(-1)).toMatchObject({ method: 'PUT', path: '/account/board-entry/visibility', body: { visibility: 'private' } });
    expect(r.svc.view().visibility).toBe('private');
    const failing = createBoardEntry({
      api: memoryAccount(() => replyOf(500)).api,
      session: () => session, scope: () => 'a-1', profiles: () => [profile('p1', 'Ada')], active: () => profile('p1', 'Ada'), changed() {},
    });
    failing.connect(session);
    await expect(failing.setVisibility('private')).rejects.toThrow();
    expect(failing.view().visibility).toBe('public');
  });
  it('choose publishes that profile with chosen:true; an active switch then publishes nothing', async () => {
    const r = rig();
    await r.svc.sync();
    await r.svc.choose('p2');
    expect(r.puts().at(-1)!.body).toEqual({ profileId: 'p2', name: 'Bo', country: 'DE', chosen: true, look: LOOK });
    expect(r.svc.view().boardProfileId).toBe('p2');
    const n = r.puts().length;
    r.st.active = r.st.profiles[1]; r.st.active = r.st.profiles[0];
    await r.svc.sync();
    expect(r.puts()).toHaveLength(n);
  });
  it('a rename of a non-board profile publishes nothing once another is chosen', async () => {
    const r = rig();
    await r.svc.sync(); await r.svc.choose('p2');
    const n = r.puts().length;
    r.st.profiles[0].name = 'Renamed';
    await r.svc.sync();
    expect(r.puts()).toHaveLength(n);
  });
  it('a deleted chosen profile falls back to the active profile with chosen:false', async () => {
    const r = rig();
    await r.svc.sync(); await r.svc.choose('p2');
    r.st.profiles = [r.st.profiles[0]];
    await r.svc.sync();
    expect(r.puts().at(-1)!.body).toEqual({ profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, look: LOOK });
  });
  it('connect resets: a new identity reads again', async () => {
    const r = rig();
    await r.svc.sync();
    r.svc.connect(null);
    expect(r.svc.view().status).toBe('off');
    r.svc.connect(session);
    await r.svc.sync();
    expect(r.requests.filter(q => q.method === 'GET')).toHaveLength(2);
  });
  it('2325 publishes the look the profile wears and again when it changes, not while the server holds it', async () => {
    const r = rig({ stored: { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: LOOK } });
    await r.svc.sync();
    expect(r.puts()).toHaveLength(0);
    r.st.active!.skin = { id: 'spiky', parts: ['antlers'] };
    r.st.active!.color = 'Lila';
    await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.puts()[0].body).toMatchObject({ look: { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:logo' } });
  });
  it('2325 an entry stored without a look (published by an older client) gets the look once', async () => {
    const r = rig({ stored: { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null } });
    await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.puts()[0].body).toMatchObject({ look: LOOK });
  });
  it('2325 a look the server trims (items it does not count as owned) is not sent again', async () => {
    const r = rig({ trim: look => ({ ...look, parts: [] }) });
    r.st.active!.skin = { id: 'bumps', parts: ['antlers'] };
    await r.svc.sync(); await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(1);
    expect(r.server.look).toEqual(LOOK);
    r.st.active!.skin = { id: 'bumps', parts: ['apron'] };
    await r.svc.sync();
    expect(r.puts()).toHaveLength(2);
    // A new session forgets what it sent: one publish, then quiet again.
    r.svc.connect(r.st.session);
    await r.svc.sync(); await r.svc.sync();
    expect(r.puts()).toHaveLength(3);
  });
});
