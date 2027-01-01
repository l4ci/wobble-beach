import { describe, expect, it, vi } from 'vitest';
import type { PresenceClientMsg } from '@wobble/shared/protocol';
import { createBoardEntry } from '../../../src/app/board-entry';
import { createPresence, type PresenceDeps } from '../../../src/app/presence';
import type { PresenceSocket } from '../../../src/net/presence';
import type { Profile } from '../../../src/config/types';
import type { AccountSession } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf } from './memory-account';

const session: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
const ada = { id: 'p1', name: 'Ada', country: 'DE', skin: { id: 'bumps', parts: [] }, color: 'Orange', ball: 'ball:logo' } as unknown as Profile;

/**
 * The real board entry service and the real presence service on one fake account API (#2327 review). The server's entry starts
 * as the empty entry a new account reads (`emptyBoardEntry`: every field null), and the pass route answers 409 until it has a name.
 */
function rig() {
  const entry: Record<string, unknown> = { profileId: null, name: null, country: null, chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: null };
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  const { api, requests } = memoryAccount(async ({ method, path, body }) => {
    if (path === '/account/presence/pass') return entry.name === null ? replyOf(409, { error: 'no-entry' }) : replyOf(201, { pass: 'pass-1', expiresAt: 9 });
    if (method === 'PUT') { await held; Object.assign(entry, { profileId: body!.profileId, name: body!.name, country: body!.country, chosen: body!.chosen }); }
    return replyOf(200, { ...entry });
  });
  const sent: PresenceClientMsg[] = [], opens: (() => void)[] = [];
  const data = new Map<string, string>();
  const presenceDeps: PresenceDeps = {
    api, signedIn: () => true, visible: () => true, published: () => board.published(),
    friends: { setOwnPresence: vi.fn(), setPresence: vi.fn(), clearPresence: vi.fn(), refresh: vi.fn(async () => {}), setMatch: vi.fn() },
    open: () => ({ send: m => { sent.push(m); }, onOpen: cb => { opens.push(cb); }, onMessage: () => {}, onClose: () => {}, close: () => {} }) satisfies PresenceSocket,
    setTimeout: () => 0, clearTimeout: () => {}, random: () => 1, now: () => 0,
    kv: { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); } },
  };
  const presence = createPresence(presenceDeps);
  const board = createBoardEntry({
    api, session: () => session, scope: () => 'a-1', profiles: () => [ada], active: () => ada,
    changed: () => presence.update(),
  });
  board.connect(session);
  const passes = () => requests.filter(r => r.path === '/account/presence/pass');
  return { board, presence, passes, release, sent, opens };
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('2327 presence and the board entry', () => {
  it('an empty entry is not published: after its 409, naming the entry asks for exactly one pass and the socket opens', async () => {
    const r = rig();
    const sync = r.board.sync();   // reads the empty entry, then holds the publish
    await flush(); await flush();
    expect(r.board.published()).toBe(false);
    expect(r.passes()).toHaveLength(1);   // 409: no entry
    r.release();
    await sync;
    await flush();
    expect(r.board.published()).toBe(true);
    expect(r.passes()).toHaveLength(2);
    r.opens.forEach(f => f());
    expect(r.sent).toEqual([{ t: 'hello', pass: 'pass-1', team: true }]);
  });
});
