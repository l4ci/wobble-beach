import { describe, expect, it, vi } from 'vitest';
import { BEAT_STALE_MS, createPushFlow, PUSH_ROOM_MS, type PushFlowDeps } from '../../../../src/app/push/flow';
import { KEYS } from '../../../../src/storage/keys';

/** #3210: the host of a kept room returns to it. */
function page(store = new Map<string, string>(), over: Partial<PushFlowDeps> = {}) {
  const at = { now: 1_000, room: null as string | null, phase: 'idle', error: null as string | null, visible: true };
  const push = {
    view: () => ({ state: 'on' }) as ReturnType<PushFlowDeps['push']['view']>,
    subscribe: () => () => {}, hosting: vi.fn(async () => true), offer: vi.fn(async () => {}), withdraw: vi.fn(),
  };
  const calls = { resumeRoom: vi.fn(), roomGone: vi.fn(), openLobby: vi.fn(), openFriends: vi.fn() };
  const flow = createPushFlow({
    push, tap: null, now: () => at.now, ready: () => true, signedIn: () => true, idle: () => true, hostedRoom: () => at.room, seat: () => 'seat',
    online: () => !['idle', 'failed'].includes(at.phase), friendsLoaded: () => true, invited: () => false,
    loadFriends: () => {}, openTournament: () => {}, inviteOver: () => {}, openGoals: () => {}, openSeason: () => {}, openNews: () => {}, openPlaytest: () => {},
    kv: { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); }, remove: k => { store.delete(k); } },
    conn: () => ({ phase: at.phase, error: at.error }), rules: () => ({ mode: 'online', turbo: false, setsMode: 1, custom: {} }) as never,
    visible: () => at.visible, account: () => 'me', untouched: () => true, ...calls, ...over,
  });
  const host = async (): Promise<void> => { at.room = 'ABCD'; at.phase = 'waiting'; flow.step(); await Promise.resolve(); await Promise.resolve(); };
  return { flow, at, calls, store, push, host };
}
/** The first page is closed, as the browser says on `pagehide`. */
async function closed(): Promise<ReturnType<typeof page>> {
  const first = page();
  await first.host();
  first.flow.left();
  return first;
}
const kept = (store: Map<string, string>) => JSON.parse(store.get(KEYS.pushRoom) ?? 'null') as { code: string; seat: string; at: number } | null;

describe('the waiting room of a host who can be told (#3210)', () => {
  it('stores code and seat once the server was told, and renews the time', async () => {
    const t = page();
    await t.host();
    expect(kept(t.store)).toMatchObject({ code: 'ABCD', seat: 'seat', at: 1_000 });
    t.at.now = 60_000; t.flow.beat();
    expect(kept(t.store)?.at).toBe(60_000);
  });
  it('stores nothing when the server was not told', async () => {
    const t = page();
    t.push.hosting.mockResolvedValue(false);
    await t.host();
    expect(kept(t.store)).toBeNull();
  });
  it('goes back to the room when the game is opened again', async () => {
    const first = await closed();
    const next = page(first.store);
    next.flow.step(); next.flow.step();
    expect(next.calls.resumeRoom).toHaveBeenCalledTimes(1);
    expect(next.calls.resumeRoom.mock.calls[0]![0]).toMatchObject({ code: 'ABCD', seat: 'seat' });
  });
  it('goes back on a tap on "your game is ready", and opens the lobby without a room', async () => {
    const t = page();
    t.flow.step();
    t.flow.tapped('/#push=ready'); t.flow.step();
    expect(t.calls.openLobby).toHaveBeenCalledTimes(1);
    const first = await closed();
    const next = page(first.store, { tap: { to: 'ready' } });
    next.flow.step();
    expect(next.calls.resumeRoom).toHaveBeenCalledTimes(1);
    expect(next.calls.openLobby).not.toHaveBeenCalled();
  });
  it('after ten minutes says so only to a player who tapped the message', async () => {
    for (const tap of [undefined, { to: 'ready' } as const]) {
      const first = await closed();
      const next = page(first.store, { tap: tap ?? null });
      next.at.now = 1_000 + PUSH_ROOM_MS + 1;
      next.flow.step();
      expect(next.calls.resumeRoom).not.toHaveBeenCalled();
      expect(next.calls.roomGone).toHaveBeenCalledTimes(tap ? 1 : 0);
      expect(kept(next.store)).toBeNull();
    }
  });
  it('a second page leaves the room to the page that still renews it', async () => {
    const first = page();
    await first.host();
    const second = page(first.store);
    second.flow.step();
    expect(second.calls.resumeRoom).not.toHaveBeenCalled();
    expect(kept(first.store)).not.toBeNull();
    const later = page(first.store);
    later.at.now = 1_000 + BEAT_STALE_MS;
    later.flow.step();
    expect(later.calls.resumeRoom).toHaveBeenCalledTimes(1);
  });
  it('a replaced page stops, does not return and keeps the stored room', async () => {
    const t = page();
    await t.host();
    t.at.room = null; t.at.phase = 'failed'; t.at.error = 'replaced'; t.flow.step(); t.flow.shown(); t.flow.step();
    t.at.phase = 'idle'; t.flow.step();
    expect(t.calls.resumeRoom).not.toHaveBeenCalled();
    expect(kept(t.store)).not.toBeNull();
  });
  it('returns at the start only for a player who has not touched anything', async () => {
    const first = await closed();
    const next = page(first.store, { untouched: () => false });
    next.flow.step();
    expect(next.calls.resumeRoom).not.toHaveBeenCalled();
  });
  it('drops the room of another account, and returns nowhere without a session', async () => {
    const first = await closed();
    const out = page(first.store, { account: () => null });
    out.flow.step();
    expect(kept(first.store)).not.toBeNull();
    const other = page(first.store, { account: () => 'other' });
    other.flow.step();
    expect(other.calls.resumeRoom).not.toHaveBeenCalled();
    expect(kept(first.store)).toBeNull();
  });
  it('keeps the room after a failure that does not say that it is gone', async () => {
    const first = await closed();
    const next = page(first.store);
    next.calls.resumeRoom.mockImplementation(() => { next.at.phase = 'waiting'; next.at.room = 'ABCD'; });
    next.flow.step();
    next.at.room = null; next.at.phase = 'failed'; next.at.error = 'closed'; next.at.visible = false; next.flow.step();
    expect(kept(next.store)).not.toBeNull();
  });
  it('forgets a room the player left or that found its guest', async () => {
    for (const phase of ['idle', 'found']) {
      const t = page();
      await t.host();
      t.at.room = null; t.at.phase = phase; t.flow.step();
      expect(kept(t.store)).toBeNull();
    }
  });
  it('says so once after a tap when the server no longer has the room', async () => {
    const first = await closed();
    const next = page(first.store, { tap: { to: 'ready' } });
    next.calls.resumeRoom.mockImplementation(() => { next.at.phase = 'waiting'; next.at.room = 'ABCD'; });
    next.flow.step();
    next.at.room = null; next.at.phase = 'failed'; next.at.error = 'not-found'; next.flow.step(); next.flow.step();
    expect(next.calls.roomGone).toHaveBeenCalledTimes(1);
    expect(kept(next.store)).toBeNull();
  });
  it('returns after a lost connection once each time the page is in front', async () => {
    const t = page();
    await t.host();
    t.at.room = null; t.at.phase = 'failed'; t.at.error = 'closed-socket';
    t.at.visible = false; t.flow.step();
    expect(t.calls.resumeRoom).not.toHaveBeenCalled();
    t.at.visible = true; t.flow.step(); t.flow.step();
    expect(t.calls.resumeRoom).toHaveBeenCalledTimes(1);
    t.flow.shown(); t.flow.step();
    expect(t.calls.resumeRoom).toHaveBeenCalledTimes(2);
  });
});
