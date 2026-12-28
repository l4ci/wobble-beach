import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { RECONNECT_MS } from '../../../src/config/net';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHistoryReader } from '../../../src/game/online-history';
import { onlineMatch, type OnlineVerify } from '../../../src/game/online-match';
import { pauseMemory, resumeOnline, type OnlineReturn } from '../../../src/game/online-resume';
import { pauseGame, resumeGame, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { Channel } from '../../../src/net/channel';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { LockstepPast } from '../../../src/net/lockstep';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';
import { fakeLink, handChannel, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, points: 5 } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const SEED = HS.seed;

interface Peer { app: AppState; deps: TickDeps; overs: Side[]; effects: string[]; ends: unknown[] }
interface World { ms: number; gone: [boolean, boolean]; peers: [Peer, Peer]; link: FakeLink }

/** Not idle, and different per side and tick, so other inputs for the same tick would show as a desync. */
const script = (side: number, salt = 0) => (t: number): InputFrame => {
  const right = (t + side * 37 + salt) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: (t + salt) % 70 === 0, jumpPressed: (t + salt) % 70 === 0 };
};

function page(side: Side, salt: number, start: (app: AppState) => void): Peer {
  const app = createAppState({ createFxState, rng: seededRng(side + 1 + salt) }), overs: Side[] = [], effects: string[] = [], ends: unknown[] = [];
  const heard = (name: string) => () => { effects.push(name); };
  const sinks = {
    hud: app.session.hud, faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost() {}, blobColor: () => '#fff', nameOf: () => '',
    onGameOver: (x: Side) => { overs.push(x); }, onMatchEnd: (e: unknown) => { ends.push(e); },
    hitSound: heard('hit'), wallSound() {}, netSound() {}, jumpSound: heard('jump'), landSound() {}, sandSound() {}, pointSound: heard('point'), matchEndSound() {}, countdownSound() {}, serveSound() {},
    buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
  } as unknown as EffectSinks;
  let sampled = 0;
  start(app);
  return { app, overs, effects, ends, deps: { rng: seededRng(99), controls: () => [script(side, salt)(sampled++), IDLE], updateDecor() {}, sinks } };
}
const seat = (w: World, side: Side) => ({ now: () => w.ms, present: () => !w.gone[side], peerGone: () => w.gone[1 - side]! });

function world(): World {
  const w = { ms: 0, gone: [false, false], link: fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0 }) } as unknown as World;
  w.peers = [0, 1].map(s => page(s as Side, 0, app => onlineMatch(app).start({ result: HS, side: s as Side, channel: w.link.ends[s as Side], build: 'b', ...seat(w, s as Side) }))) as [Peer, Peer];
  return w;
}
const online = (p: Peer) => p.app.session.online;
const ticks = (p: Peer): number => online(p).runner?.ticks ?? 0;
function step(w: World, who: readonly Side[] = [0, 1]): void {
  w.ms += 1000 / 60; w.link.advance();
  for (const s of who) tickGame(w.peers[s].app, w.peers[s].deps);
}
function until(w: World, done: () => boolean, who?: readonly Side[], cap = 40_000): void {
  for (let i = 0; i < cap && !done(); i++) step(w, who);
  expect(done()).toBe(true);
}

/** What the closed page had kept: the pauses and the time away. The inputs come from the other side. */
const kept = (p: Peer) => ({ pause: pauseMemory(online(p).control!), away: [...online(p).away] as [number, number] });

/** The page of `side` ends without a word. The other one notices and waits `awayMs`. */
function crash(w: World, side: Side, awayMs: number) {
  const memory = kept(w.peers[side]), stay = (1 - side) as Side;
  w.gone[side] = true;
  onlineMatch(w.peers[stay].app).linkLost();
  for (let i = 0; i < 5; i++) step(w, [stay]);
  w.ms += awayMs;
  return memory;
}
/** A new page on a new link: it asks, reads the inputs and starts there. */
function comeBack(w: World, side: Side, memory: ReturnType<typeof kept>, over: Partial<OnlineReturn> = {}): Peer {
  const stay = (1 - side) as Side, since = online(w.peers[stay]).reconnectSince!;
  w.gone[side] = false;
  w.link = fakeLink({ seed: 8, minLatency: 1, maxLatency: 1, jitter: 0 });
  const line = w.link.ends[side], reader = createHistoryReader(SEED, HS.delay), later: NetMsg[] = [];
  let past: LockstepPast | null = null;
  const off = line.onMessage(m => { if (m.t === 'history') past = reader.take(m); else later.push(m); });
  line.send({ t: 'sync', match: SEED, next: 0, remoteNext: 0, verified: -1 });
  onlineMatch(w.peers[stay].app).linkRestored(w.link.ends[stay]);
  until(w, () => past !== null, [stay]);
  off();
  const away = [...memory.away] as [number, number];
  away[side] += w.ms - since;
  const peer = page(side, 1000, app => resumeOnline(app, { result: HS, side, channel: line, build: 'b', ...seat(w, side) },
    { past: past!, pause: memory.pause, away, leftMs: RECONNECT_MS - away[side], ...over }));
  w.peers[side] = peer;
  return peer;
}
const playing = (w: World) => () => w.peers.every(p => online(p).phase === 'playing' && online(p).reconnectSince === null);
const scored = (p: Peer): boolean => p.app.session.match.score.some(n => n > 0);

describe('the other side of a closed page (#2964)', () => {
  it('answers a page that starts over with the inputs of both sides, once per link', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), channel = handChannel();
    onlineMatch(app).start({ result: HS, side: 0, channel, build: 'b' });
    const ask: NetMsg = { t: 'sync', match: SEED, next: 0, remoteNext: 0, verified: -1 };
    channel.deliver(ask); channel.deliver(ask);
    expect(channel.sent.filter(m => (m.t as string) === 'history')).toEqual([{ t: 'history', match: SEED, from: 0, n: 0, host: 0, guest: 0, verified: -1, body: '' }]);
  });
  it('does not tell a page about another match', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), channel = handChannel();
    onlineMatch(app).start({ result: HS, side: 0, channel, build: 'b' });
    channel.deliver({ t: 'sync', match: 1, next: 0, remoteNext: 0, verified: -1 });
    expect(channel.sent.filter(m => m.t === 'history')).toEqual([]);
  });
});

describe('a page that was closed or crashed goes on with the match (#2964)', () => {
  const moments: [string, (w: World) => void][] = [
    ['at 0:0', w => { until(w, () => w.peers.every(p => ticks(p) >= 40)); expect(w.peers.some(scored)).toBe(false); }],
    ['during a rally after a point', w => { until(w, () => w.peers.every(p => scored(p) && p.app.session.match.phase === 'play')); }],
    ['in the break after a point', w => { until(w, () => w.peers.every(scored)); }],
  ];
  it.each(moments.flatMap(([when, reach]) => ([0, 1] as const).map(side => ({ when, reach, side }))))('$when, side $side: the same match to one agreed result', ({ reach, side }) => {
    const w = world();
    reach(w);
    const memory = crash(w, side, 5_000), stay = w.peers[1 - side]!, before = [...stay.app.session.match.score], confirmed = online(stay).runner!.confirmedTicks;
    const back = comeBack(w, side, memory);
    expect(back.app.session.match.score).toEqual(before);
    expect(back.app.session.match.setScores).toEqual(stay.app.session.match.setScores);
    expect(back.effects).toEqual([]);   // the past was heard and seen before
    until(w, playing(w));
    expect(online(back).runner!.confirmedTicks).toBeGreaterThanOrEqual(confirmed - HS.maxPredictionTicks);
    until(w, () => w.peers.every(p => online(p).phase === 'ended'));
    expect(w.peers.map(p => online(p).endReason)).toEqual(['over', 'over']);
    expect(w.peers[0].overs).toHaveLength(1);
    expect(w.peers[1].overs).toEqual(w.peers[0].overs);
    expect(checksumMatch(w.peers[0].app.session.match)).toBe(checksumMatch(w.peers[1].app.session.match));
    const logs = w.peers.map(p => online(p).lockstep!.framesThrough(online(p).runner!.stepped));
    expect(logs[0]).toEqual(logs[1]);
  });

  it.each([0, 1] as const)('side %i at match point', side => {
    const w = world(), point = () => { const m = w.peers[1 - side]!.app.session.match; return Math.max(...m.score) >= 4; };
    until(w, point);
    comeBack(w, side, crash(w, side, 3_000));
    until(w, () => w.peers.every(p => online(p).phase === 'ended'));
    expect(w.peers.map(p => online(p).endReason)).toEqual(['over', 'over']);
    expect(w.peers[1].overs).toEqual(w.peers[0].overs);
  });

  it.each([[0, 0], [0, 1], [1, 0], [1, 1]] as const)('side %i closes while side %i is paused: the pause of the other side stays, the used time too', (side, pauser) => {
    const w = world();
    until(w, () => w.peers.every(scored));
    pauseGame(w.peers[pauser].app, { openMenu() {} });
    until(w, () => w.peers.every(p => online(p).phase.startsWith('paused')));
    for (let i = 0; i < 600; i++) step(w);
    const memory = crash(w, side, 4_000);
    comeBack(w, side, memory);
    const linked = () => w.peers.every(p => online(p).reconnectSince === null);
    until(w, linked);
    if (pauser === side) until(w, playing(w));   // the new page has no pause menu open
    else {
      for (let i = 0; i < 30; i++) step(w);
      expect(online(w.peers[side]).phase).toBe('paused-remote');
      resumeGame(w.peers[pauser].app, { closeMenu() {} });
      until(w, playing(w));
    }
    for (const p of w.peers) { expect(online(p).pauseBudgetLeft[pauser]).toBeLessThanOrEqual(21); expect(online(p).pauseBudgetLeft[1 - pauser]).toBe(30); }
    const at = Math.max(...w.peers.map(ticks));
    until(w, () => w.peers.every(p => ticks(p) > at + 200));
    expect(w.peers.map(p => online(p).endReason)).toEqual([null, null]);
  });

  it.each([[0, 0], [0, 1], [1, 0], [1, 1]] as const)('side %i closes in the countdown after a pause of side %i: the match goes on without a new one, and the time counted stays used', (side, pauser) => {
    const w = world(), counting = () => w.peers.every(p => online(p).control!.resumeLeft > 0);
    until(w, () => w.peers.every(scored));
    pauseGame(w.peers[pauser].app, { openMenu() {} });
    for (let i = 0; i < 600; i++) step(w);
    resumeGame(w.peers[pauser].app, { closeMenu() {} });
    until(w, counting);
    for (let i = 0; i < 60; i++) step(w);
    expect(counting()).toBe(true);
    const memory = crash(w, side, 4_000);
    expect(memory.pause.used[pauser]).toBeGreaterThan(10_800);
    expect(memory.pause.used[1 - pauser]).toBe(0);
    comeBack(w, side, memory);
    until(w, playing(w));
    expect(w.peers.map(p => online(p).control!.resumeLeft)).toEqual([0, 0]);
    const at = Math.max(...w.peers.map(ticks));
    until(w, () => w.peers.every(p => ticks(p) > at + 200));
    for (const p of w.peers) { expect(online(p).endReason).toBeNull(); expect(online(p).pauseBudgetLeft[pauser]).toBeLessThanOrEqual(20); }
  });

  it('both sides, one after the other', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    for (const side of [0, 1, 0] as const) { comeBack(w, side, crash(w, side, 2_000)); until(w, playing(w)); const at = ticks(w.peers[0]); until(w, () => w.peers.every(p => ticks(p) > at + 90)); }
    until(w, () => w.peers.every(p => online(p).phase === 'ended'));
    expect(w.peers.map(p => online(p).endReason)).toEqual(['over', 'over']);
  });
});

describe('the waiting time (#2964)', () => {
  it('closing the page again and again uses up one window, and the player who stayed wins', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    for (let i = 0; i < 2; i++) { comeBack(w, 1, crash(w, 1, 25_000)); until(w, playing(w)); const at = ticks(w.peers[0]); until(w, () => ticks(w.peers[0]) > at + 60); }
    crash(w, 1, 0);
    const stay = w.peers[0], left = onlineMatch(stay.app).reconnectDeadline()! - w.ms;
    expect(left).toBeLessThan(10_000);
    expect(online(stay).reconnectLeft).toBeLessThanOrEqual(10);
    w.ms += left - 100; tickGame(stay.app, stay.deps);
    expect(online(stay).phase).toBe('reconnecting');
    w.ms += 100; tickGame(stay.app, stay.deps);
    expect(online(stay)).toMatchObject({ phase: 'ended', endReason: 'disconnected', departureEnd: { winner: 0 } });
  });
  it('does not shorten the window of the player who stayed', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    comeBack(w, 1, crash(w, 1, 40_000)); until(w, playing(w));
    w.gone[0] = true;
    onlineMatch(w.peers[1].app).linkLost();
    expect(onlineMatch(w.peers[1].app).reconnectDeadline()! - w.ms).toBe(RECONNECT_MS);
  });
  it('a loss of the link without a closed page takes nothing from it', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    for (const p of w.peers) onlineMatch(p.app).linkLost();
    w.ms += 30_000;
    w.link = fakeLink({ seed: 9, minLatency: 1, maxLatency: 1, jitter: 0 });
    for (const s of [0, 1] as const) onlineMatch(w.peers[s].app).linkRestored(w.link.ends[s]);
    until(w, playing(w));
    expect(w.peers.map(p => online(p).away)).toEqual([[0, 0], [0, 0]]);
  });
  it('the returned page has only what is left, until the other side answers', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    const memory = crash(w, 1, 50_000), back = comeBack(w, 1, memory);
    const left = onlineMatch(back.app).reconnectDeadline()! - w.ms;
    expect(left).toBeGreaterThan(9_000); expect(left).toBeLessThanOrEqual(10_000);
  });
});

describe('the time to play the past again (#2964)', () => {
  /** The past, and `ms` go by while the new page reads it. */
  const slow = (w: World, past: LockstepPast, ms: number): LockstepPast => { let once = ms; return { verified: past.verified, get frames() { w.ms += once; once = 0; return past.frames; } }; };
  it('counts against what is left', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    const memory = crash(w, 1, 30_000), back = comeBack(w, 1, memory, { past: slow(w, online(w.peers[0]).lockstep!.past(), 4_000), leftMs: 10_000 });
    expect(onlineMatch(back.app).reconnectDeadline()! - w.ms).toBe(6_000);
    until(w, playing(w));
  });
  it('a page that needs longer than that does not take the match up, and sends and uploads nothing', () => {
    const w = world(), ended = vi.fn();
    until(w, () => w.peers.every(scored));
    const memory = crash(w, 1, 50_000), past = online(w.peers[0]).lockstep!.past(), sent: NetMsg[] = [];
    const line: Channel = { send: m => { sent.push(m); }, onMessage: () => () => {} };
    let app!: AppState;
    expect(() => page(1, 1000, a => { app = a; resumeOnline(a, { result: HS, side: 1, channel: line, build: 'b', ...seat(w, 1), verify: { ended, idle() {}, confirmed() {} } as unknown as OnlineVerify },
      { past: slow(w, past, 4_000), pause: memory.pause, away: memory.away, leftMs: 2_000 }); })).toThrow('time');
    expect(app.session.online.phase).toBe('idle');
    expect(sent).toEqual([]);
    expect(ended).not.toHaveBeenCalled();
  });
});

it('a past that holds the end of the match leaves nothing behind when the time is over (#2964)', () => {
  const w = world();
  until(w, () => w.peers.every(scored));
  const { pause, away } = kept(w.peers[1]);
  until(w, () => w.peers.every(p => online(p).phase === 'ended'), undefined, 200_000);
  const past = online(w.peers[0]).lockstep!.past();
  let app!: AppState;
  expect(() => page(1, 1000, a => { app = a; resumeOnline(a, { result: HS, side: 1, channel: { send() {}, onMessage: () => () => {} }, build: 'b', ...seat(w, 1) }, { past, pause, away, leftMs: 0 }); })).toThrow('no time left');
  expect(app.session.online.phase).toBe('idle');
  expect(app.session.mode).not.toBe('online');
});
it('the next match does not report its end to the record of the one before (#2964)', () => {
  const w = world(), onEnd = vi.fn(), [p] = w.peers;
  online(p).onEnd = onEnd;
  onlineMatch(p.app).start({ result: { ...HS, seed: SEED + 1 }, side: 0, channel: w.link.ends[0], build: 'b', ...seat(w, 0) });
  onlineMatch(p.app).giveUp();
  expect(online(p).phase).toBe('ended');
  expect(onEnd).not.toHaveBeenCalled();
});
it('a page hears of the end of its match before the result is paid (#2964)', () => {
  const w = world(), heard: number[] = [];
  for (const p of w.peers) online(p).onEnd = () => { heard.push(p.ends.length + p.overs.length); };
  until(w, () => w.peers.every(p => online(p).phase === 'ended'), undefined, 200_000);
  expect(w.peers.every(p => p.ends.length + p.overs.length > 0)).toBe(true);
  expect(heard).toEqual([0, 0]);
});

describe('a returned page cannot change the match (#2964)', () => {
  it('other inputs for ticks the other side has are dropped there, and the match does not go on with them', () => {
    const w = world();
    until(w, () => w.peers.every(scored));
    const stay = w.peers[0], had = online(stay).lockstep!.past().frames[1].length;
    const memory = crash(w, 1, 1_000);
    const forge = (past: LockstepPast): LockstepPast => ({ ...past, frames: [past.frames[0], past.frames[1].map((f, t) => (t > 100 ? { ...f, left: false, right: false, axis: 0 } : f))] });
    const real = online(stay).lockstep!.past().frames[1].slice(0, had);
    comeBack(w, 1, memory, { past: forge(online(stay).lockstep!.past()) });
    until(w, () => w.peers.some(p => online(p).phase === 'ended'));
    expect(online(stay).lockstep!.past().frames[1].slice(0, had)).toEqual(real);
    expect(online(stay).endReason).toBe('desync');
  });
});

describe('the inputs on the wire (#2964)', () => {
  const sent = () => {
    const w = world(), out: Extract<NetMsg, { t: 'history' }>[] = [];
    until(w, () => ticks(w.peers[0]) >= 4_000);
    const line: Channel = { send: m => { if (m.t === 'history') out.push(m); }, onMessage: () => () => {} };
    onlineMatch(w.peers[0].app).linkLost(); onlineMatch(w.peers[0].app).linkRestored(line);
    onlineMatch(w.peers[0].app).receive({ t: 'sync', match: SEED, next: 0, remoteNext: 0, verified: -1 });
    return { out, past: online(w.peers[0]).lockstep!.past() };
  };
  it('arrive whole and in order, in parts', () => {
    const { out, past } = sent(), reader = createHistoryReader(SEED, HS.delay);
    expect(out.length).toBeGreaterThan(1);
    expect(out.map(m => reader.take(m)).at(-1)).toEqual(past);
  });
  it('are refused from the first part on when they are more than the closed page can have made, or one side is far ahead', () => {
    const { out, past } = sent(), had = past.frames[1].length;
    const read = (ticks: number, over: Partial<(typeof out)[0]> = {}) => () => createHistoryReader(SEED, HS.delay, { side: 1, ticks }).take({ ...out[0]!, ...over });
    expect(read(had)).not.toThrow();
    expect(read(had - 200)).not.toThrow();   // played after the last write
    expect(read(had - 400)).toThrow('too many');
    expect(read(had, { host: had + 200 })).toThrow('too many');
    expect(read(had, { guest: had - 200 })).toThrow('too many');
  });
  it('a missing, repeated or foreign part is refused', () => {
    const { out } = sent(), [a, b] = [out[0]!, out[1]!];
    expect(() => createHistoryReader(SEED, HS.delay).take(b)).toThrow('missing');
    const twice = createHistoryReader(SEED, HS.delay); twice.take(a);
    expect(() => twice.take(a)).toThrow('missing');
    const mixed = createHistoryReader(SEED, HS.delay); mixed.take(a);
    expect(() => mixed.take({ ...b, host: b.host + 1 })).toThrow('belong');
    expect(() => createHistoryReader(SEED, HS.delay).take({ ...a, verified: 28 })).toThrow('checkpoint');
    expect(() => createHistoryReader(SEED, HS.delay).take({ ...a, body: 'A9999' })).toThrow('unreadable');
    expect(createHistoryReader(1, HS.delay).take(a)).toBeNull();
  });
  it('the playtest moves are refused in a match without them (#2982)', () => {
    const part = (flags: string) => ({ t: 'history' as const, match: SEED, host: 60, guest: 60, verified: 29, from: 0, n: 60, body: `${flags}*60` });
    for (const flags of ['Fg', 'Fw', '/Fg']) {
      expect(() => createHistoryReader(SEED, HS.delay).take(part(flags)), flags).toThrow('unreadable');
      expect(createHistoryReader(SEED, HS.delay, undefined, true).take(part(flags))?.frames[0]).toHaveLength(60);
    }
  });
});
