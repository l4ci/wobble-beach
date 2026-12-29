import { describe, expect, it, vi } from 'vitest';
import type { WatchHead, WatchList, WatchRules, WatchServerMsg } from '@wobble/shared/protocol';
import { createLiveWatch, watchUrls, type LiveWatchDeps } from '../../../src/app/live-watch';
import { createWatchedMatch } from '../../../src/app/watched-match';
import type { WatchSocket } from '../../../src/net/watch-socket';
import { replayFixture } from '../../support/replay-fixture';
import { encodeInputBody } from '../../../src/storage/input-body';
import { SIM_VERSION } from '../../../src/sim/version';

const { log } = replayFixture(1200, { mode: 'online', simVersion: SIM_VERSION, setsMode: 1 });
const look = (name: string) => ({ name, country: 'DE', color: name === 'Mia' ? 'Rot' : 'Blau', ball: 'classic', skin: { id: 'bumps', parts: [] } });
const head = (over: Partial<WatchHead> = {}): WatchHead => ({ seed: 42, sim: SIM_VERSION, rules: log.rules as unknown as WatchRules, daytime: 'noon', seasons: [], looks: [look('Mia'), look('Ben')], ...over });
const LIST: WatchList = { running: 3, matches: [{ id: 'a', kind: 'ranked', score: [4, 2], viewers: 5, full: false, looks: [look('Mia'), look('Ben')] }] };
const inputs = (from: number, n: number): WatchServerMsg => ({ t: 'inputs', from, n, body: encodeInputBody(log.frames.slice(from, from + n)) });

function setup(reply: () => Promise<{ status: number; body: unknown }> = async () => ({ status: 200, body: LIST })) {
  let now = 0;
  const timers = new Map<number, { at: number; fn: () => void }>(); let ids = 0;
  const sockets: { id: string; pass: string | null; closed: boolean; say(m: WatchServerMsg): void; drop(): void }[] = [];
  const session: LiveWatchDeps['session'] = { replayPlayer: null };
  const connect = (id: string, pass: string | null): WatchSocket => {
    let message: (m: WatchServerMsg) => void = () => {}, close = (): void => {};
    const s = { id, pass, closed: false, say: (m: WatchServerMsg) => { message(m); }, drop: () => { close(); } };
    sockets.push(s);
    return { onMessage: f => { message = f; }, onClose: f => { close = f; }, close: () => { s.closed = true; } };
  };
  const d = {
    session, now: () => now, visible: vi.fn(() => true), online: vi.fn(() => true), fetchList: vi.fn((_pass: string | null) => reply()), changed: vi.fn(), showList: vi.fn(), showMatch: vi.fn((start: Parameters<LiveWatchDeps['showMatch']>[0]) => { start((deps, host) => createWatchedMatch(deps, host, connect)); }),
    setTimeout: (fn: () => void, ms: number) => { timers.set(++ids, { at: now + ms, fn }); return ids; }, clearTimeout: (id: unknown) => { timers.delete(id as number); },
  };
  const watch = createLiveWatch(d);
  const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  return { d, watch, sockets, session, flush, last: () => sockets.at(-1)!,
    play: (ticks: number) => { for (let i = 0; i < ticks; i++) session.replayPlayer?.advance(); },
    async pass(ms: number) { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); } await flush(); } };
}

describe('the list of running matches (#2895)', () => {
  it('loads when a screen wants it and refreshes only while one does', async () => {
    const f = setup();
    expect(f.watch.list.state).toBe('loading');
    f.watch.want('list'); await f.flush();
    expect(f.watch.list).toMatchObject({ state: 'ready', running: 3, matches: LIST.matches });
    await f.pass(10_000); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
    f.watch.want(null); await f.pass(60_000); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('does not ask from a hidden page, and asks at once when a player returns to the list', async () => {
    const f = setup(); f.watch.want('list'); await f.flush();
    f.d.visible.mockReturnValue(false); await f.pass(40_000); await f.pass(40_000);
    expect(f.d.fetchList).toHaveBeenCalledTimes(1);
    f.d.visible.mockReturnValue(true); f.watch.refresh(); await f.flush();
    expect(f.d.fetchList).toHaveBeenCalledTimes(2);
    f.watch.refresh(); await f.flush(); expect(f.d.fetchList, 'fresh enough').toHaveBeenCalledTimes(2);
  });
  it('asks within a second after an own match, which shows no page change', async () => {
    const f = setup(); f.watch.want('list'); await f.flush();
    f.d.visible.mockReturnValue(false); for (let i = 0; i < 60; i++) await f.pass(1_000);
    f.d.visible.mockReturnValue(true); await f.pass(1_000);
    expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('asks once a minute on the main menu, so that Watch knows on which tab to open (#3081)', async () => {
    const f = setup(); f.watch.want('home'); await f.flush(); expect(f.watch.list.state).toBe('ready');
    await f.pass(59_000); expect(f.d.fetchList).toHaveBeenCalledTimes(1);
    await f.pass(1_000); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('has no live matches while the device is offline, and asks at once when it is back (#3081)', async () => {
    const f = setup(); f.watch.want('list'); await f.flush();
    f.d.online.mockReturnValue(false); f.watch.connection();
    expect(f.watch.list).toMatchObject({ state: 'off', running: 0, matches: [] });
    await f.pass(60_000); expect(f.d.fetchList, 'not while offline').toHaveBeenCalledTimes(1);
    f.d.online.mockReturnValue(true); f.watch.connection();
    expect(f.watch.list.state).toBe('loading'); await f.flush();
    expect(f.watch.list).toMatchObject({ state: 'ready', running: 3 }); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('drops an answer that was on its way when the device went offline (#3081)', async () => {
    const f = setup(); f.watch.want('list'); f.d.online.mockReturnValue(false); f.watch.connection(); await f.flush();
    expect(f.watch.list).toMatchObject({ state: 'off', matches: [] });
  });
  it('asks for the main menu once a minute, and neither from a hidden page nor during an own match (#3081)', async () => {
    const f = setup(); f.watch.want('home'); await f.flush();
    await f.pass(59_000); expect(f.d.fetchList).toHaveBeenCalledTimes(1);
    await f.pass(1_000); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
    f.d.visible.mockReturnValue(false); for (let i = 0; i < 5; i++) await f.pass(60_000);
    expect(f.d.fetchList).toHaveBeenCalledTimes(2);
    f.d.visible.mockReturnValue(true); f.watch.refresh(); await f.flush();
    expect(f.d.fetchList).toHaveBeenCalledTimes(3);
  });
  it.each(['home', 'list'] as const)('does not keep asking a server without live watching for %s, only when a screen opens later (#3081)', async screen => {
    const f = setup(async () => ({ status: 404, body: null })); f.watch.want(screen); await f.flush();
    for (let i = 0; i < 5; i++) await f.pass(60_000);
    f.watch.refresh(); await f.flush();
    expect(f.d.fetchList).toHaveBeenCalledTimes(1);
    f.watch.want(null); f.watch.want(screen); await f.flush();
    expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('stays without live matches when the device is back and the server has none to offer (#3081)', async () => {
    const f = setup(async () => ({ status: 404, body: null })); f.watch.want('list'); await f.flush();
    f.d.online.mockReturnValue(false); f.watch.connection(); f.d.online.mockReturnValue(true); f.watch.connection();
    expect(f.watch.list.state).toBe('off');
  });
  it.each([[404, 'off'], [500, 'failed'], [200, 'failed']] as const)('answers %i without a list with %s', async (status, state) => {
    const f = setup(async () => ({ status, body: null })); f.watch.want('list'); await f.flush();
    expect(f.watch.list.state).toBe(state);
  });
  it('asks again with the pass of the player who signs in, and drops what only friends may see when they sign out (#2895)', async () => {
    const own = { ...LIST.matches[0]!, id: 'p', kind: 'private' as const };
    let body: WatchList = LIST;
    const f = setup(async () => ({ status: 200, body })); f.watch.want('list'); await f.flush();
    expect(f.d.fetchList).toHaveBeenLastCalledWith(null);
    body = { running: 4, matches: [own, ...LIST.matches] };
    f.watch.identify('pass-1'); await f.flush();
    expect(f.d.fetchList).toHaveBeenLastCalledWith('pass-1');
    expect(f.watch.list).toMatchObject({ running: 4, matches: [{ id: 'p' }, { id: 'a' }] });
    f.watch.open('p'); expect(f.last()).toMatchObject({ id: 'p', pass: 'pass-1' });
    body = LIST; f.watch.identify(null);
    expect(f.watch.list, 'before the server answers').toMatchObject({ running: 3, matches: [{ id: 'a' }] });
    await f.flush(); expect(f.d.fetchList).toHaveBeenLastCalledWith(null);
    f.watch.open('a'); expect(f.last()).toMatchObject({ id: 'a', pass: null });
  });
  it('takes no answer that was asked for by the player before', async () => {
    const own = { ...LIST.matches[0]!, kind: 'private' as const }, answers: ((r: { status: number; body: unknown }) => void)[] = [];
    const f = setup(() => new Promise(resolve => { answers.push(resolve); })); f.watch.identify('pass-1'); f.watch.want('list'); f.watch.identify(null);
    answers[0]!({ status: 200, body: { running: 1, matches: [own] } }); await f.flush();
    expect(f.watch.list).toMatchObject({ state: 'loading', matches: [] });
    answers[1]!({ status: 200, body: LIST }); await f.flush();
    expect(f.watch.list).toMatchObject({ state: 'ready', running: 3 });
  });
  it('waits for the page to show before it asks for another player, and asks for nothing no screen shows', async () => {
    const f = setup(); f.watch.identify('pass-1'); await f.flush(); expect(f.d.fetchList).not.toHaveBeenCalled();
    f.watch.want('list'); await f.flush(); f.d.visible.mockReturnValue(false); f.watch.identify(null); await f.pass(5_000);
    expect(f.d.fetchList).toHaveBeenCalledTimes(1);
    f.d.visible.mockReturnValue(true); await f.pass(1_000); expect(f.d.fetchList).toHaveBeenCalledTimes(2);
  });
  it('keeps the last list when one refresh fails, and loads again on Retry', async () => {
    let ok = true;
    const f = setup(async () => { if (!ok) throw new Error('offline'); return { status: 200, body: LIST }; });
    f.watch.want('list'); await f.flush(); ok = false;
    await f.pass(10_000); expect(f.watch.list.state).toBe('ready');
    await f.pass(10_000); expect(f.watch.list.state, 'two in a row').toBe('failed');
    ok = true; f.watch.retry(); expect(f.watch.list.state).toBe('loading'); await f.flush();
    expect(f.watch.list.state).toBe('ready');
  });
});

describe('watching one match (#2895)', () => {
  const live = () => {
    const f = setup(); f.watch.open('a'); f.last().say({ t: 'match', id: 'a', kind: 'ranked', head: head(), to: 600, viewers: 7 });
    f.last().say(inputs(0, 600)); f.play(1);
    return f;
  };
  it('goes from connecting to live with names, kind and number of spectators', () => {
    const f = setup(); f.watch.open('a');
    expect(f.d.showMatch).toHaveBeenCalledOnce(); expect(f.last().id).toBe('a');
    expect(f.watch.match).toMatchObject({ phase: 'connecting', looks: null });
    f.last().say({ t: 'match', id: 'a', kind: 'ranked', head: head(), to: 600, viewers: 7 });
    expect(f.watch.match?.phase, 'still on the way to the present').toBe('connecting');
    f.last().say(inputs(0, 600)); f.play(1);
    expect(f.watch.match).toMatchObject({ phase: 'live', viewers: 7, kind: 'ranked' });
    expect(f.watch.match!.looks!.map(l => l.name)).toEqual(['Mia', 'Ben']);
    f.last().say({ t: 'viewers', n: 8 }); expect(f.watch.match!.viewers).toBe(8);
  });
  it('says that it waits for the players after two seconds without play', async () => {
    const f = live(); f.play(200);
    expect(f.watch.match!.phase).toBe('live'); await f.pass(2_100);
    expect(f.watch.match!.phase).toBe('waiting');
    f.last().say(inputs(600, 120)); f.play(1);
    expect(f.watch.match!.phase).toBe('live');
  });
  it('plays what it has before it shows the end', () => {
    const f = live(); f.last().say({ t: 'end', reason: 'over' });
    expect(f.watch.match!.phase).toBe('live'); f.play(200);
    expect(f.watch.match).toMatchObject({ phase: 'over', winner: null });
    expect(f.last().closed).toBe(true);
  });
  /** The first match is over here, and its players are still together. */
  const waits = () => { const f = live(); f.last().say({ t: 'end', reason: 'over', rematch: true }); f.play(200); return f; };
  it('goes on with the rematch on the same connection', () => {
    const f = waits(), first = f.session.replayPlayer;
    expect(f.watch.match).toMatchObject({ phase: 'over', rematch: true }); expect(f.last().closed).toBe(false);
    f.last().say({ t: 'match', id: 'b', kind: 'quick', head: head({ seed: 43 }), to: 60, viewers: 3 });
    f.last().say(inputs(0, 120)); f.play(1);
    expect(f.session.replayPlayer).not.toBe(first);
    expect(f.watch.match).toMatchObject({ phase: 'live', rematch: false, viewers: 3, winner: null });
    f.last().drop(); f.play(200); f.watch.again();
    expect(f.last().id, 'Retry connects to the match that was on').toBe('b');
  });
  it.each([['the server says that none comes', (s: { say(m: WatchServerMsg): void }) => { s.say({ t: 'end', reason: 'over' }); }], ['the connection is lost', (s: { drop(): void }) => { s.drop(); }]])('stays with the end, without a rematch, when %s', (_, happens) => {
    const f = waits(); f.d.changed.mockClear(); happens(f.last());
    expect(f.watch.match).toMatchObject({ phase: 'over', rematch: false }); expect(f.d.changed).toHaveBeenCalled(); expect(f.last().closed).toBe(true);
  });
  it('leaves no connection behind when the player goes while waiting for a rematch', () => {
    const f = waits(); f.watch.close();
    expect([f.watch.match, f.session.replayPlayer, f.last().closed]).toEqual([null, null, true]);
  });
  it('stops at once when the match may not be watched any more', () => {
    const f = live(), { tick } = f.session.replayPlayer!; f.last().say({ t: 'end', reason: 'unavailable' }); f.play(5);
    expect([f.watch.match!.phase, f.session.replayPlayer!.tick]).toEqual(['unavailable', tick]);
  });
  it('calls a closed connection lost, before and during the match, and connects again on Retry', () => {
    const f = setup(); f.watch.open('a'); f.last().drop();
    expect(f.watch.match!.phase).toBe('lost');
    f.watch.again(); expect(f.sockets).toHaveLength(2); expect(f.last().id).toBe('a');
    const g = live(); g.last().drop(); g.play(200);
    expect(g.watch.match!.phase).toBe('lost');
  });
  it.each([['another simulation', { sim: SIM_VERSION + 1 }], ['rules nobody can play', { rules: { mode: 'bot' } as unknown as WatchRules }]])('does not start with %s', (_, over) => {
    const f = setup(); f.watch.open('a'); f.last().say({ t: 'match', id: 'a', kind: 'quick', head: head(over), to: 60, viewers: 1 });
    expect(f.watch.match!.phase).toBe('unavailable'); expect(f.session.replayPlayer).toBeNull(); expect(f.last().closed).toBe(true);
  });
  it('gives up when a part is missing', () => {
    const f = live(); f.last().say(inputs(660, 60)); expect(f.watch.match!.phase).toBe('unavailable');
  });
  it('returns to the list with a notice when the last place is gone', () => {
    const f = setup(); f.watch.open('a'); f.last().say({ t: 'error', code: 'full' });
    expect(f.d.showList).toHaveBeenCalledOnce(); expect(f.watch.match).toBeNull(); expect(f.watch.list.full).toBe(true);
    f.watch.open('b'); expect(f.watch.list.full).toBe(false);
  });
  it('leaves nothing behind when it closes, and ignores what comes late', () => {
    const f = live(), old = f.last(); f.watch.close();
    expect([f.watch.match, f.session.replayPlayer, old.closed]).toEqual([null, null, true]);
    old.say(inputs(600, 60)); old.drop(); expect(f.watch.match).toBeNull();
  });
});

it('finds the watch addresses next to signaling', () => {
  expect(watchUrls('wss://x.test/api/signal')).toEqual({ socket: 'wss://x.test/api/watch', list: `https://x.test/api/watch/matches?sim=${SIM_VERSION}` });
  expect(watchUrls('ws://127.0.0.1:4000/signal').list).toBe(`http://127.0.0.1:4000/watch/matches?sim=${SIM_VERSION}`);
});

describe('a match picked in the bracket of a tournament (#2895)', () => {
  const from = () => ({ pass: 'cup-pass', back: vi.fn(), full: vi.fn() });
  it('opens with the pass of the tournament, also on Retry, and leads back to the bracket', () => {
    const f = setup(), by = from(); f.watch.identify('own-pass');
    f.watch.open('t1', by); expect(f.last()).toMatchObject({ id: 't1', pass: 'cup-pass' });
    f.last().drop(); f.watch.again(); expect(f.last()).toMatchObject({ id: 't1', pass: 'cup-pass' });
    f.watch.others(); expect(by.back).toHaveBeenCalledTimes(1); expect(f.d.showList).not.toHaveBeenCalled();
  });
  it('goes back to the bracket when the last place is gone, without a notice in the list', () => {
    const f = setup(), by = from(); f.watch.open('t1', by);
    f.last().say({ t: 'error', code: 'full' });
    expect(by.full).toHaveBeenCalledTimes(1); expect(f.d.showList).not.toHaveBeenCalled();
    expect(f.watch.list.full).toBe(false); expect(f.watch.match).toBeNull();
  });
  it('is nothing to the next match, which comes from the list', () => {
    const f = setup(), by = from(); f.watch.identify('own-pass'); f.watch.open('t1', by); f.watch.close();
    f.watch.others(); expect(f.d.showList).toHaveBeenCalledTimes(1);
    f.watch.open('a'); expect(f.last()).toMatchObject({ id: 'a', pass: 'own-pass' });
    f.watch.others(); expect(f.d.showList).toHaveBeenCalledTimes(2); expect(by.back).not.toHaveBeenCalled();
  });
});
