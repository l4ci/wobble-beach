import { describe, expect, it, vi } from 'vitest';
import { createPushFlow, INVITE_GRACE_MS, type PushFlowDeps } from '../../../../src/app/push/flow';

function setup(over: Partial<PushFlowDeps> = {}) {
  const at = { now: 0, room: null as string | null, state: 'loading' };
  const subscribers: (() => void)[] = [];
  const push = {
    view: () => ({ state: at.state }) as ReturnType<PushFlowDeps['push']['view']>,
    subscribe: (fn: () => void) => { subscribers.push(fn); return () => {}; },
    hosting: vi.fn(async () => true), offer: vi.fn(async () => {}), withdraw: vi.fn(),
  };
  const calls = { openFriends: vi.fn(), openLobby: vi.fn(), openTournament: vi.fn(), inviteOver: vi.fn(), loadFriends: vi.fn(), openGoals: vi.fn(), openSeason: vi.fn(), openNews: vi.fn(), openPlaytest: vi.fn() };
  const flow = createPushFlow({
    push, tap: null, now: () => at.now, ready: () => true, signedIn: () => true, idle: () => true, hostedRoom: () => at.room, seat: () => 'seat',
    online: () => false, kv: { get: () => null, set: () => {}, remove: () => {} }, conn: () => ({ phase: 'idle', error: null }),
    rules: () => ({}) as never, visible: () => true, resumeRoom: () => {}, roomGone: () => {}, account: () => 'me', untouched: () => true, friendsLoaded: () => true, invited: () => false, ...calls, ...over,
  });
  return { flow, push, calls, at, changed: () => { for (const fn of subscribers) fn(); } };
}

describe('push flow', () => {
  it('opens the place of a tap, and nothing for another path', () => {
    const t = setup();
    t.flow.tapped('/#push=friends'); t.flow.step();
    t.flow.tapped('/#push=tournament&room=r1'); t.flow.step();
    t.flow.tapped('/#push=ready'); t.flow.step();
    t.flow.tapped('https://else.test/#push=friends'); t.flow.step();
    expect(t.calls.openFriends).toHaveBeenCalledTimes(1);
    expect(t.calls.openTournament).toHaveBeenCalledWith('r1');
    expect(t.calls.openLobby).toHaveBeenCalledTimes(1);
  });
  it('3211 opens the place of a tapped reminder', () => {
    const t = setup();
    for (const to of ['goals', 'season', 'news', 'playtest']) { t.flow.tapped(`/#push=${to}`); t.flow.step(); }
    expect([t.calls.openGoals, t.calls.openSeason, t.calls.openNews, t.calls.openPlaytest].map(f => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
  });
  it('moves nothing during a match', () => {
    const t = setup({ idle: () => false, tap: { to: 'friends' } });
    t.flow.step();
    expect(t.calls.openFriends).not.toHaveBeenCalled();
  });
  it('says that an invite is over once the connection brought none', () => {
    const t = setup({ tap: { to: 'invite' } });
    t.flow.step();
    t.at.now = 2_000; t.flow.step();
    expect(t.calls.inviteOver).not.toHaveBeenCalled();
    t.flow.connected(true); t.flow.step();
    t.at.now += INVITE_GRACE_MS; t.flow.step(); t.flow.step();
    expect(t.calls.inviteOver).toHaveBeenCalledTimes(1);
  });
  it('stays quiet when the invite shows', () => {
    let invited = false;
    const t = setup({ tap: { to: 'invite' }, invited: () => invited });
    t.flow.connected(true); t.flow.step();
    invited = true; t.flow.step();
    t.at.now = 60_000; t.flow.step();
    expect(t.calls.inviteOver).not.toHaveBeenCalled();
  });
  it('offers messages in a waiting room and tells the server the seat once they are on', () => {
    const t = setup();
    t.at.room = 'ABCD'; t.flow.step(); t.flow.step();
    expect(t.push.offer).toHaveBeenCalledTimes(1);
    expect(t.push.hosting).not.toHaveBeenCalled();
    t.at.state = 'on'; t.changed(); t.changed();
    expect(t.push.hosting).toHaveBeenCalledTimes(1);
    expect(t.push.hosting).toHaveBeenCalledWith('seat');
    t.at.room = null; t.flow.step();
    expect(t.push.withdraw).toHaveBeenCalledWith('waiting');
  });
});
