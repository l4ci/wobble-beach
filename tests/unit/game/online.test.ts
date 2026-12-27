import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { QUIPS } from '../../../src/data/quips';
import { OVER_GRACE_MS, RECONNECT_MS } from '../../../src/config/net';
import { onlineMatch, onlineColors, onlineProfileAt, quitDeparture, type OnlineVerify } from '../../../src/game/online-match';
import { bothNamed, deviceLost, gameOver, matchConfig, nameOf, pauseGame, resumeGame, tickGame, twoHumans, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchStats, Side } from '../../../src/sim/types';
import type { Profile } from '../../../src/config/types';
import { fakeLink, handChannel, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string, skin = 'bumps'): Cosmetics => ({ name, color, skin: { id: skin, parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const result = (o: Partial<HandshakeResult> = {}): HandshakeResult =>
  ({ rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange', 'crown'), cos('Gus', 'Blau')], ...o });

interface Peer { app: AppState; deps: TickDeps; recorded: number[]; frames: () => InputFrame; hold: { frame: InputFrame; tick: number } }

function peer(side: Side, link: FakeLink, hs = result(), script: (tick: number) => InputFrame = () => IDLE, now?: () => number): Peer {
  const app = createAppState({ createFxState, rng: seededRng(side + 1) });
  const recorded: number[] = [];
  const hold = { frame: IDLE, tick: 0 };
  const sinks = {
    hud: app.session.hud, faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: (w: Side) => deviceLost(app, w),
    blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
    onGameOver: (w: Side) => gameOver(app, w, app.session.match.stats as MatchStats, {
      burstConfetti() {}, buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame: w2 => { recorded.push(w2); },
    }),
    hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
    buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
  } as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(99), controls: () => [script(hold.tick++), IDLE], updateDecor() {}, sinks };
  onlineMatch(app).start({ result: hs, side, channel: link.ends[side], build: 'b', now });
  return { app, deps, recorded, frames: () => hold.frame, hold };
}

const script = (side: number) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};

function play(link: FakeLink, peers: [Peer, Peer], until: (p: Peer[]) => boolean, cap = 30000, maxTicks = Infinity): void {
  for (let i = 0; i < cap && !until(peers); i++) { link.advance(); for (const p of peers) if (ticks(p) < maxTicks) tickGame(p.app, p.deps); }
}
const ticks = (p: Peer) => p.app.session.online.runner?.ticks ?? 0;

describe('display metadata after startOnline (#283)', () => {
  const meta = (c: Cosmetics, country: string, level: number | null): Cosmetics => ({ ...c, country, level });
  const hs = (): HandshakeResult => result({ cosmetics: [meta(cos('Hanna', 'Orange'), 'DE', 4), meta(cos('Gus', 'Blau'), 'FR', 9)] });
  it('host and guest both hold [host, guest] metadata, never their own data on both sides', () => {
    const link = fakeLink({ seed: 3 });
    const [host, guest] = [peer(0, link, hs()), peer(1, link, hs())];
    for (const p of [host, guest]) {
      expect(p.app.session.playerLevels).toEqual([4, 9]);
      expect(p.app.session.playerCountries).toEqual(['DE', 'FR']);
    }
  });
  it('local profile data never overwrites the remote claim', () => {
    const link = fakeLink({ seed: 3 });
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.profile = { id: 'me', name: 'Me', color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'US', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };
    app.session.stats = { me: { ...app.session.stats['me'], xp: 99999 } as never };
    onlineMatch(app).start({ result: hs(), side: 1, channel: link.ends[1], build: 'b' });
    expect(app.session.playerLevels).toEqual([4, 9]);
    expect(app.session.playerCountries).toEqual(['DE', 'FR']);
  });
  it('a new match with swapped roles follows the new host/guest order', () => {
    const link = fakeLink({ seed: 3 });
    const app = createAppState({ createFxState, rng: seededRng(1) });
    onlineMatch(app).start({ result: hs(), side: 0, channel: link.ends[0], build: 'b' });
    expect([app.session.playerLevels, app.session.playerCountries]).toEqual([[4, 9], ['DE', 'FR']]);
    const swapped = result({ cosmetics: [meta(cos('Gus', 'Blau'), 'FR', 9), meta(cos('Hanna', 'Orange'), 'DE', 4)] });
    const link2 = fakeLink({ seed: 4 });
    onlineMatch(app).start({ result: swapped, side: 1, channel: link2.ends[1], build: 'b' });
    expect([app.session.playerLevels, app.session.playerCountries]).toEqual([[9, 4], ['FR', 'DE']]);
  });
});

describe('online match from a handshake (AC-1, AC-2)', () => {
  it('starts and rematches advance match identity on both sides, while pause and reconnect holds preserve it', () => {
    const link = fakeLink({ seed: 16 });
    const hs = result(); hs.cosmetics[0].ball = 'ball:earth'; hs.cosmetics[1].ball = 'ball:swirl';
    const peers: [Peer, Peer] = [peer(0, link, hs), peer(1, link, hs)];
    const balls = () => peers.map(p => p.app.session.ballBySide);
    expect(balls()).toEqual([['ball:earth', 'ball:swirl'], ['ball:earth', 'ball:swirl']]);
    expect(peers.map(p => p.app.session.online.side)).toEqual([0, 1]);
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([1, 1]);
    play(link, peers, ps => ps.every(p => ticks(p) >= 30));
    pauseGame(peers[0].app, { openMenu() {} });
    play(link, peers, ps => ps.every(p => p.app.session.online.phase.startsWith('paused')));
    expect(peers.map(p => p.app.session.online.phase)).toEqual(['paused-local', 'paused-remote']);
    for (let i = 0; i < 50; i++) { link.advance(); for (const p of peers) tickGame(p.app, p.deps); }
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([1, 1]);
    resumeGame(peers[0].app, { closeMenu() {} });
    play(link, peers, ps => ps.every(p => p.app.session.online.phase === 'playing'));
    for (const p of peers) onlineMatch(p.app).linkLost();
    expect(peers.map(p => p.app.session.online.phase)).toEqual(['reconnecting', 'reconnecting']);
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([1, 1]);
    const restored = fakeLink({ seed: 17 });
    for (const side of [0, 1] as const) onlineMatch(peers[side].app).linkRestored(restored.ends[side]);
    play(restored, peers, ps => ps.every(p => p.app.session.online.phase === 'playing'));
    expect(peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([1, 1]);
    expect(balls()).toEqual([['ball:earth', 'ball:swirl'], ['ball:earth', 'ball:swirl']]);
    const rematch = fakeLink({ seed: 18 });
    for (const side of [0, 1] as const) onlineMatch(peers[side].app).start({ result: { ...hs, seed: 999 }, side, channel: rematch.ends[side], build: 'b' });
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([2, 2]);
    expect(peers.map(p => p.app.session.match.setScores)).toEqual([[], []]);
    play(rematch, peers, ps => ps.every(p => ticks(p) >= 30));
    expect(peers.map(p => p.app.session.matchIdentity)).toEqual([2, 2]);
  });
  it('both sides build the same MatchConfig from the handshake rules and stay in lockstep for 1000 ticks', () => {
    const link = fakeLink({ seed: 3, minLatency: 1, maxLatency: 3 });
    const host = peer(0, link, result(), script(0)), guest = peer(1, link, result(), script(1));
    host.app.session.level = 3; host.app.session.custom.on = false; host.app.session.turbo = false;
    guest.app.session.level = 1; guest.app.session.custom.on = true;
    play(link, [host, guest], ps => ps.every(p => ticks(p) >= 1000), 30000, 1000);
    const [a, b] = [host, guest].map(p => matchConfig(p.app));
    expect(a).toEqual(b);
    expect(a).toMatchObject({ targetScore: 10, sets: 3, level: 1, isBot: [false, false], mode: 'online' });
    expect(ticks(host)).toBe(ticks(guest));
    // The live matches may stand a different number of confirmed ticks apart (prediction lag moves with the traffic);
    // the checkpoints both sides recorded must agree.
    const [hc, gc] = [host, guest].map(p => p.app.session.online.checkpoints);
    const common = [...hc!.keys()].filter(k => gc!.has(k));
    expect(common.length).toBeGreaterThan(20);
    for (const k of common) expect(hc!.get(k)).toBe(gc!.get(k));
    expect(host.app.session.online.phase).toBe('playing');
  });
  it('leaves the local rules untouched', () => {
    const link = fakeLink({ seed: 1 });
    const guest = peer(1, link);
    const s = guest.app.session;
    s.level = 2; s.custom.on = true; s.turbo = false; s.setsMode = 1;
    const before = structuredClone({ level: s.level, custom: s.custom, turbo: s.turbo, setsMode: s.setsMode });
    onlineMatch(guest.app).start({ result: result(), side: 1, channel: link.ends[1], build: 'b' });
    onlineMatch(guest.app).leave();
    expect({ level: s.level, custom: s.custom, turbo: s.turbo, setsMode: s.setsMode }).toEqual(before);
    expect(s.mode).toBe('bot');
  });
});

describe('cosmetics per side (AC-3)', () => {
  it('Orange for both: the host keeps Orange, the guest takes the first free colour, on both sides the same', () => {
    const link = fakeLink({ seed: 1 });
    const hs = result({ cosmetics: [cos('Hanna', 'Orange', 'crown'), cos('Gus', 'Orange', 'wave')] });
    const [host, guest] = [peer(0, link, hs), peer(1, link, hs)];
    for (const p of [host, guest]) {
      expect(p.app.session.resolvedColor).toEqual(['Orange', 'Blau']);
      expect(p.app.session.skins.map(k => k.id)).toEqual(['crown', 'wave']);
      expect([nameOf(p.app, 0), nameOf(p.app, 1)]).toEqual(['Hanna', 'Gus']);
      expect(p.app.session.ballBySide).toEqual(['ball:logo', 'ball:logo']);
    }
  });
  it('an unknown guest colour counts as taken', () => {
    expect(onlineColors([cos('a', 'Blau'), cos('b', 'Nope')])).toEqual(['Blau', 'Orange']);
    expect(onlineColors([cos('a', 'Orange'), cos('b', 'Blau')])).toEqual(['Orange', 'Blau']);
  });
});

describe('point callout per side (#2887)', () => {
  it('after each point the winner reads a cheer and the loser a losing text, on host and guest', () => {
    const link = fakeLink({ seed: 1 });
    const peers: [Peer, Peer] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    const mid = (list: readonly string[]): string => list[Math.floor(0.5 * list.length)]!;
    const seen: string[][] = [[], []], expected: string[][] = [[], []];
    peers.forEach((p, side) => {
      let winner: Side | null = null;
      p.deps.sinks.pointSound = w => { winner = w; };
      const controls = p.deps.controls;
      // Read in the tick after the point, when its callout is on show.
      p.deps.controls = () => {
        const zoom = p.app.session.hud.zoomFx;
        if (winner !== null && zoom) { seen[side]!.push(zoom.text); expected[side]!.push(mid(winner === side ? QUIPS.player : QUIPS.bot)); winner = null; }
        return controls();
      };
    });
    play(link, peers, () => expected.every(list => new Set(list).size === 2));
    expect(expected.map(list => new Set(list).size), 'each side won and lost a point').toEqual([2, 2]);
    expect(seen).toEqual(expected);
  });
});

describe('statistics (AC-4)', () => {
  it('only the local side has a profile', () => {
    const link = fakeLink({ seed: 1 });
    const [host, guest] = [peer(0, link), peer(1, link)];
    const prof = { id: 'p' } as Profile;
    host.app.session.profile = prof; guest.app.session.profile = prof;
    expect([onlineProfileAt(host.app.session, 0), onlineProfileAt(host.app.session, 1)]).toEqual([prof, null]);
    expect([onlineProfileAt(guest.app.session, 0), onlineProfileAt(guest.app.session, 1)]).toEqual([null, prof]);
  });
});

describe('desync (AC-5)', () => {
  it('a forged remote frame ends both sides with a message and no statistics', () => {
    const tamper = (msg: NetMsg, from: 0 | 1): NetMsg =>
      from === 1 && msg.t === 'input' && msg.tick >= 400 && msg.tick < 440 ? { ...msg, frame: { ...msg.frame, left: msg.frame.right, right: msg.frame.left, axis: -msg.frame.axis } } : msg;
    const link = fakeLink({ seed: 2, tamper });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'), 3000);
    for (const p of [host, guest]) {
      expect(p.app.session.online.phase).toBe('ended');
      expect(p.app.session.online.endReason).toBe('desync');
      expect(p.app.session.online.message).not.toBe('');
      expect(p.recorded).toEqual([]);
    }
  });
});

describe('every end goes through the one ended transition (#1296)', () => {
  const pauseFields = (p: Peer) => {
    const o = p.app.session.online;
    return { phase: o.phase, endReason: o.endReason, pauseLocal: o.pauseLocal, pauseRemote: o.pauseRemote, pauseSince: o.pauseSince, reconnectSince: o.reconnectSince, held: o.held.length };
  };
  const cleared = (endReason: string) => ({ phase: 'ended', endReason, pauseLocal: null, pauseRemote: null, pauseSince: null, reconnectSince: null, held: 0 });

  it('a desync reported while paused ends the match with the pause fields cleared on both sides', () => {
    const [a, b] = [handChannel(), handChannel()];
    const link = { ends: [a, b], advance() {} } as unknown as FakeLink;
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    const held: [NetMsg[], NetMsg[]] = [[], []];   // checksums from tick 59 on wait, so both sides keep a checkpoint to forge against
    const sent = [0, 0];
    const pump = () => {
      for (const [from, to] of [[0, 1], [1, 0]] as const) {
        const src = [a, b][from], dst = [a, b][to];
        for (; sent[from] < src.sent.length; sent[from]++) {
          const msg = src.sent[sent[from]];
          if (msg.t === 'checksum' && msg.tick >= 59) held[from].push(msg); else dst.deliver(msg);
        }
      }
    };
    for (let i = 0; i < 3000 && !held.every(h => h.some(m => m.t === 'checksum' && m.tick === 59)); i++) {
      pump(); tickGame(host.app, host.deps); tickGame(guest.app, guest.deps);
    }
    pauseGame(host.app, { openMenu() {} });
    for (let i = 0; i < 50 && guest.app.session.online.phase !== 'paused-remote'; i++) { pump(); tickGame(host.app, host.deps); tickGame(guest.app, guest.deps); }
    expect([host, guest].map(p => p.app.session.online.phase)).toEqual(['paused-local', 'paused-remote']);
    const forged = (m: NetMsg): NetMsg => (m.t === 'checksum' ? { ...m, sum: m.sum + 1 } : m);
    b.deliver(forged(held[0].find(m => m.t === 'checksum' && m.tick === 59)!));
    a.deliver(forged(held[1].find(m => m.t === 'checksum' && m.tick === 59)!));
    for (const p of [host, guest]) {
      expect(pauseFields(p)).toEqual(cleared('desync'));
      expect(p.app.session.online.message).not.toBe('');
      expect(p.recorded).toEqual([]);
    }
  });

  it('an over settle ends the match with the pause fields cleared and the same result recorded once per side', () => {
    const link = fakeLink({ seed: 5 });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of [host, guest]) p.app.session.match.score = [9, 0];
    play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'));
    for (const p of [host, guest]) {
      expect(pauseFields(p)).toEqual(cleared('over'));
      expect(p.app.session.online.message).toBe('');
      expect(p.app.session.online.settledAt).not.toBeNull();
      expect(p.recorded).toHaveLength(1);
      expect(p.app.session.match.phase).toBe('over');
    }
    expect(guest.recorded).toEqual(host.recorded);
  });
});

describe('terminal paths release the channel to the rematch handshake', () => {
  it('a desync that arrives between two ticks still disposes the runner on the next tick', () => {
    const tamper = (msg: NetMsg, from: 0 | 1): NetMsg =>
      from === 1 && msg.t === 'input' && msg.tick >= 400 && msg.tick < 440 ? { ...msg, frame: { ...msg.frame, left: msg.frame.right, right: msg.frame.left, axis: -msg.frame.axis } } : msg;
    const link = fakeLink({ seed: 2, tamper });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    const spies = [host, guest].map(p => vi.spyOn(p.app.session.online.runner!, 'dispose'));
    play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'), 3000);
    for (const p of [host, guest]) tickGame(p.app, p.deps);
    for (const s of spies) expect(s).toHaveBeenCalled();
  });
});

describe('desync near the end of the match', () => {
  /** Tick on which the clean run reaches `over`. */
  function overTick(seed: number): number {
    const link = fakeLink({ seed });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of [host, guest]) p.app.session.match.score = [9, 0];
    let at = -1;
    play(link, [host, guest], ps => { if (at < 0 && ps[0].app.session.match.phase === 'over') at = ticks(ps[0]) - 1; return ps.every(p => p.app.session.online.phase === 'ended'); });
    return at;
  }
  it.each([1, 2, 3, 4, 5, 6])('a frame forged up to the final tick ends both sides in desync without statistics (seed %i)', seed => {
    const T = overTick(seed);
    for (const [from, to] of [[T - 40, T - 3], [T - 20, T - 3], [T - 8, T - 3]]) {
      const tamper = (msg: NetMsg, side: 0 | 1): NetMsg =>
        side === 1 && msg.t === 'input' && msg.tick >= from && msg.tick <= to ? { ...msg, frame: { ...msg.frame, left: msg.frame.right, right: msg.frame.left, axis: -msg.frame.axis } } : msg;
      const link = fakeLink({ seed, tamper });
      const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
      for (const p of [host, guest]) p.app.session.match.score = [9, 0];
      play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'));
      for (const p of [host, guest]) {
        expect([from, p.app.session.online.phase, p.app.session.online.endReason]).toEqual([from, 'ended', 'desync']);
        expect(p.app.session.online.message).not.toBe('');
        expect(p.recorded).toEqual([]);
      }
    }
  }, 20_000); // Keep all six final-tick seeds; shared gate CPU load can exceed the default 5 seconds.
  it('a mismatching later checkpoint already buffered beats the late terminal checksum: desync, nothing recorded', () => {
    const [a, b] = [handChannel(), handChannel()];
    const link = { ends: [a, b], advance() {} } as unknown as FakeLink;
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of [host, guest]) p.app.session.match.score = [9, 0];
    const o = host.app.session.online;
    const sent = [0, 0];
    const held: NetMsg[] = [];
    let released = false;
    const pump = () => {
      for (; sent[0] < a.sent.length; sent[0]++) {
        const msg = a.sent[sent[0]], at = guest.app.session.online.settleAt;
        if (msg.t === 'checksum' && at !== null && msg.tick === at) continue;   // the guest must not settle yet, or it stops sending
        b.deliver(msg);
      }
      for (; sent[1] < b.sent.length; sent[1]++) {
        const msg = b.sent[sent[1]], at = guest.app.session.online.settleAt;   // the guest is ahead: it knows first
        if (msg.t !== 'checksum' || at === null || msg.tick < at) { a.deliver(msg); continue; }
        if (msg.tick === at) { held.push(msg); continue; }   // the terminal checksum is delayed
        a.deliver({ ...msg, sum: msg.sum + 1 });   // a later checkpoint arrives first, forged
        if (!released && msg.tick === at + 30) { released = true; for (const m of held) a.deliver(m); }
      }
    };
    for (let i = 0; i < 30000 && o.phase === 'playing'; i++) {
      pump(); tickGame(guest.app, guest.deps);   // the guest runs ahead by the input delay
      pump(); tickGame(host.app, host.deps);
    }
    expect(released).toBe(true);
    expect(o.phase).toBe('ended');
    expect(o.endReason).toBe('desync');
    expect(host.recorded).toEqual([]);
  });
  it('an honest match is recorded only once the final checksums agree', () => {
    const link = fakeLink({ seed: 7, minLatency: 3, maxLatency: 3, jitter: 0 });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of [host, guest]) p.app.session.match.score = [9, 0];
    let early = 0;
    play(link, [host, guest], ps => { if (ps[0].app.session.match.phase === 'over' && ps[0].app.session.online.phase === 'playing') early += ps[0].recorded.length; return ps.every(p => p.app.session.online.phase === 'ended'); });
    expect(early).toBe(0);
    expect(host.recorded).toHaveLength(1);
    expect(guest.recorded).toEqual(host.recorded);
  });
});

describe('start state (peers with different local history)', () => {
  it('starts both sides from the same simulation state however long they sat in the menu', () => {
    const link = fakeLink({ seed: 4 });
    const clean = peer(0, link), dirty = peer(0, link);
    const m = dirty.app.session.match;
    m.frame = 977; m.autoRestart = 41; m.ball.ang = 2.5; m.hitStop = 3; m.timer = 17; m.server = 1; m.touches = [2, 1];
    m.bots[0].target = 123; m.bots[1].hitCd = 9; m.bots[0].plan = 'lob'; m.bots[1].noise = 0.7;
    m.blobs[0].wobV = 4; m.blobs[1].cd = 5; m.stats.rally = 8; m.trail.push({ x: 1, y: 2 });
    const ids = [m.blobs, m.blobs[0], m.ball, m.bots, m.stats, m.trail, m.blobs[0].cos];
    onlineMatch(dirty.app).start({ result: result(), side: 0, channel: link.ends[0], build: 'b' });
    expect(checksumMatch(m)).toBe(checksumMatch(clean.app.session.match));
    expect([m.blobs, m.blobs[0], m.ball, m.bots, m.stats, m.trail, m.blobs[0].cos].every((o, i) => o === ids[i])).toBe(true);
    expect(m.trail).toEqual([]);
  });
  it('keeps lockstep for 600 ticks when one peer carries a previous match', () => {
    const link = fakeLink({ seed: 8 });
    const host = peer(0, link, result(), script(0)), guest = peer(1, link, result(), script(1));
    const m = guest.app.session.match;
    m.frame = 5000; m.autoRestart = 30; m.ball.ang = 1.2; m.bots[1].target = 321;
    onlineMatch(guest.app).start({ result: result(), side: 1, channel: link.ends[1], build: 'b' });
    play(link, [host, guest], ps => ps.every(p => ticks(p) >= 600 || p.app.session.online.phase === 'ended'), 30000, 600);
    for (const p of [host, guest]) expect(p.app.session.online.endReason).toBeNull();
    expect(checksumMatch(host.app.session.match)).toBe(checksumMatch(guest.app.session.match));
  });
});

describe('pause and game over (AC-6)', () => {
  it('pauseGame online opens the menu but never sets match.phase to paused (the phase is in the checksum)', () => {
    const link = fakeLink({ seed: 1 });
    const p = peer(0, link);
    let opened = 0;
    pauseGame(p.app, { openMenu: () => { opened++; } });
    expect(p.app.session.match.phase).toBe('countdown');
    expect(p.app.session.online.phase).toBe('paused-local');
    expect(opened).toBe(1);
  });
  it('after over the runner stops and autoRestart is not drawn', () => {
    const link = fakeLink({ seed: 5 });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    host.app.session.match.score = [9, 0]; guest.app.session.match.score = [9, 0];
    play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'));
    const n = ticks(host), auto = host.app.session.match.autoRestart, frame = host.app.session.match.frame;
    for (let i = 0; i < 50; i++) { link.advance(); tickGame(host.app, host.deps); }
    expect([ticks(host), host.app.session.match.autoRestart, host.app.session.match.frame]).toEqual([n, auto, frame]);
  });
});

describe('controls (AC-7)', () => {
  it('online the local player has the one-human input layout, the HUD still names both', () => {
    const p = peer(1, fakeLink({ seed: 1 }));
    expect([twoHumans(p.app), bothNamed(p.app)]).toEqual([false, true]);
  });
  it("the guest's side-0 device moves the figure on side 1", () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
    const right: InputFrame = { ...IDLE, right: true, axis: 1 };
    const [host, guest] = [peer(0, link), peer(1, link, result(), () => right)];
    const x0 = guest.app.session.match.blobs[1].x, h0 = host.app.session.match.blobs[0].x;
    play(link, [host, guest], ps => ps.every(p => ticks(p) >= 100));
    for (const p of [host, guest]) expect(p.app.session.match.blobs[1].x).toBe(x0); // countdown ignores held input
    play(link, [host, guest], ps => ps.every(p => ticks(p) >= 210));
    for (const p of [host, guest]) {
      expect(p.app.session.match.blobs[1].x).toBeGreaterThan(x0);
      expect(p.app.session.match.blobs[0].x).toBe(h0);
    }
  });
});

describe('260 confirmed terminal ownership', () => {
  function setup() {
    const ch = handChannel(), link: FakeLink = { ends: [ch, ch], advance() {} };
    const p = peer(0, link, result({ delay: 0, rules: { ...RULES, turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, points: 5, sets: 1, deuce: false } } }));
    const m = p.app.session.match, cfg = matchConfig(p.app);
    const contact = () => {
      m.phase = 'play'; m.hitStop = 0; m.score = [4, 0]; m.touches = [0, cfg.maxTouches];
      Object.assign(m.blobs[1], { x: 600, y: 500, vy: 0, onGround: true, cd: 0 });
      Object.assign(m.ball, { x: 600, y: 430 - 23 - cfg.ballR - 5, vx: 0, vy: 0, lastHitBy: 1 });
    };
    contact(); return { p, ch, m, contact, o: p.app.session.online };
  }
  it('revokes a predicted winning contact without a result or effect', () => {
    const { p, ch, m, contact, o } = setup();
    ch.deliver({ t: 'input', tick: 0, frame: { ...IDLE, jump: true, jumpPressed: true } });
    // Seed a held predecessor without a foul, then place the next contact fixture.
    m.touches = [0, 0]; tickGame(p.app, p.deps); contact();
    tickGame(p.app, p.deps);
    expect(o.runner!.preview.phase).toBe('over'); expect(m.phase).toBe('play');
    expect(o.settleAt).toBeNull(); expect(o.held).toEqual([]); expect(p.recorded).toEqual([]);
    ch.deliver({ t: 'input', tick: 1, frame: IDLE }); tickGame(p.app, p.deps);
    expect(m.phase).toBe('play'); expect(o.runner!.preview.phase).not.toBe('over');
    expect(o.settleAt).toBeNull(); expect(p.recorded).toEqual([]);
  });
  it('ends canonical physics earlier than preview and settles using the deciding confirmed tick', () => {
    const { p, ch, m, o } = setup();
    for (let n = 0; n < 5; n++) tickGame(p.app, p.deps);
    expect(m.frame).toBe(0); expect(o.runner!.preview.frame).toBe(5);
    ch.deliver({ t: 'input', tick: 0, frame: { ...IDLE, jumpPressed: true } }); tickGame(p.app, p.deps);
    expect(m.phase).toBe('over'); expect(o.runner!.stepped).toBe(1);
    expect(o.runner!.preview.frame).toBe(1); expect(o.settleAt).toBe(29);
    expect(p.recorded).toEqual([]);
    for (let t = 1; t < 40; t++) { ch.deliver({ t: 'input', tick: t, frame: IDLE }); tickGame(p.app, p.deps); }
    expect(o.runner!.stepped).toBe(1);
    const checkpoint = ch.sent.find(msg => msg.t === 'checksum' && msg.tick === 29)!;
    ch.deliver(checkpoint); tickGame(p.app, p.deps); tickGame(p.app, p.deps);
    expect(o.endReason).toBe('over'); expect(p.recorded).toEqual([0]);
  });
});

describe('confirmed online set break', () => {
  it.each([[0.75, 210], [1, 270], [1.25, 330], [1.5, 390]])('holds the winner across delayed/reordered input and pause at speed %s', (speed, duration) => {
    const raw = fakeLink({ seed: 287, minLatency: 1, maxLatency: 4, jitter: 0.8, duplicate: 0.5 });
    let clock = 0;   // the countdown after the pause (#2966) runs on it
    const link: FakeLink = { ends: raw.ends, advance() { clock += 1000 / 60; raw.advance(); } }, now = (): number => clock;
    const hs = result({ rules: { ...RULES, custom: { ...CUSTOM_DEFAULT, on: true, speed, sets: 3, points: 5 } } });
    const peers: [Peer, Peer] = [peer(0, link, hs, undefined, now), peer(1, link, hs, undefined, now)];
    const transitions: number[][] = [[], []], sums: number[][] = [[], []];
    for (const [i, p] of peers.entries()) {
      const m = p.app.session.match;
      m.phase = 'play'; m.score = [4, 0]; Object.assign(m.ball, { x: 500, y: 599, vx: 0, vy: 5 });
      p.deps.sinks.onNextSet = () => { transitions[i].push(m.frame); sums[i].push(checksumMatch(m)); };
      p.app.session.custom.speed = i ? 0.75 : 1.5; // contrary local menus cannot change agreed speed
    }
    play(link, peers, ps => ps.every(p => p.app.session.hud.zoomFx?.setAnnouncement));
    for (const p of peers) {
      expect(p.app.session.hud.zoomFx?.text).toBe('HANNA\nGEWINNT SATZ 1');
      expect(p.app.session.match.phase).toBe('setend');
    }
    pauseGame(peers[0].app, { openMenu() {} });
    play(link, peers, ps => ps.every(p => p.app.session.online.phase.startsWith('paused')));
    // Drain cross-direction control messages and any agreed opening ticks.
    for (let i = 0; i < 50; i++) { link.advance(); for (const p of peers) tickGame(p.app, p.deps); }
    const held = peers.map(p => [p.app.session.match.timer, p.app.session.hud.zoomFx!.t]);
    for (let i = 0; i < 100; i++) { link.advance(); for (const p of peers) tickGame(p.app, p.deps); }
    expect(peers.map(p => [p.app.session.match.timer, p.app.session.hud.zoomFx!.t])).toEqual(held);
    resumeGame(peers[0].app, { closeMenu() {} });
    play(link, peers, () => transitions.every(a => a.length === 1), 3000);
    expect(transitions).toEqual([[duration + 1], [duration + 1]]);
    const head = Math.max(...peers.map(ticks)) + 20;
    play(link, peers, ps => ps.every(p => ticks(p) >= head), 3000, head);
    for (const p of peers) {
      expect(p.app.session.hud.zoomFx).toBeNull();
      expect(p.app.session.match.score).toEqual([0, 0]);
      expect(p.app.session.match.setScores).toEqual([[5, 0]]);
      expect(p.app.session.online.runner!.netStats().maxProvisionalTicks).toBeLessThanOrEqual(8);
    }
    expect(sums[0]).toEqual(sums[1]);
    const checkpoint = Math.ceil((duration + 1) / 30) * 30 - 1;
    play(link, peers, ps => ps.every(p => p.app.session.online.checkpoints.has(checkpoint)), 3000);
    expect(peers[0].app.session.online.checkpoints.get(checkpoint)).toBeDefined();
    expect(peers[0].app.session.online.checkpoints.get(checkpoint)).toBe(peers[1].app.session.online.checkpoints.get(checkpoint));
  });
});

describe('link loss around the final checkpoint (#855)', () => {
  /**
   * The host's final checkpoint never reaches the guest (the link dies with it in flight). The host still gets the guest's,
   * so it settles `over` while the guest waits.
   */
  function hostSettledGuestWaits() {
    const link = fakeLink({ seed: 5 });
    let host: Peer | null = null;
    const lossy: FakeLink = {
      advance: () => link.advance(),
      ends: [{
        send(msg) {
          const at = host?.app.session.online.settleAt ?? null;
          if (msg.t === 'checksum' && at !== null && msg.tick >= at) return;
          link.ends[0].send(msg);
        },
        onMessage: cb => link.ends[0].onMessage(cb),
      }, link.ends[1]],
    };
    host = peer(0, lossy, result(), script(0));
    const guest = peer(1, lossy, result(), script(1));
    for (const p of [host, guest]) p.app.session.match.score = [9, 0];
    const peers: [Peer, Peer] = [host, guest];
    play(lossy, peers, ps => ps[0].app.session.online.phase === 'ended');
    for (let i = 0; i < 200; i++) { lossy.advance(); for (const p of peers) tickGame(p.app, p.deps); }    return peers;
  }

  it('the side that settled over relinks and serves the missing checkpoint, so the peer settles the same result', () => {
    const [host, guest] = hostSettledGuestWaits();
    expect(host.app.session.online.endReason).toBe('over');
    expect(guest.app.session.online.phase).toBe('playing');
    onlineMatch(host.app).linkLost(); onlineMatch(guest.app).linkLost();
    expect(onlineMatch(host.app).holdsResult()).toBe(true);
    expect(guest.app.session.online.phase).toBe('reconnecting');
    const restored = fakeLink({ seed: 6 });
    onlineMatch(host.app).linkRestored(restored.ends[0]);
    onlineMatch(guest.app).linkRestored(restored.ends[1]);
    play(restored, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'), 2000);
    expect(guest.app.session.online.endReason).toBe('over');
    expect(guest.recorded).toEqual(host.recorded);
    expect(guest.recorded).toHaveLength(1);
  });

  it('a settled match holds its result only for the grace period', () => {
    const [host] = hostSettledGuestWaits();
    let clock = host.app.session.online.settledAt ?? 0;
    host.app.session.online.now = () => clock;
    expect(onlineMatch(host.app).holdsResult()).toBe(true);
    clock += OVER_GRACE_MS;
    expect(onlineMatch(host.app).holdsResult()).toBe(false);
  });
});

describe('link loss after both sides settled over (#855)', () => {
  it('shows the disconnected exit at once: no relink, no reconnect window', () => {
    const link = fakeLink({ seed: 5 });
    const peers: [Peer, Peer] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of peers) p.app.session.match.score = [9, 0];
    play(link, peers, ps => ps.every(p => p.app.session.online.phase === 'ended'));
    for (let i = 0; i < 20; i++) link.advance();   // the `settled` notes arrive
    for (const p of peers) {
      const m = onlineMatch(p.app);
      expect(p.app.session.online.endReason).toBe('over');
      expect(m.holdsResult()).toBe(false);
      m.setLink(false); m.linkLost();   // what the online service does on a closed link
      expect(p.app.session.online.reconnectSince).toBeNull();
      expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'over', connectionAlive: false });
    }
  });
});

describe('a departure between the deciding tick and its checkpoint (#2707)', () => {
  /** Both sides confirmed the game over; the checkpoint that would settle it never arrives. `events`: what the tick hands the rewards seam. */
  function decided() {
    const peers: Peer[] = [], net = { dropFinal: true };
    const link = fakeLink({ seed: 5, tamper: msg => {
      const at = Math.min(...peers.map(p => p.app.session.online.settleAt ?? Infinity));
      return net.dropFinal && msg.t === 'checksum' && msg.tick >= at ? { t: 'lost' } as unknown as NetMsg : msg;   // the guard drops it
    } });
    const events: unknown[][] = [[], []];
    for (const side of [0, 1] as const) {
      const p = peer(side, link, result(), script(side));
      p.app.session.match.score = [9, 0];
      p.deps.sinks.onMatchEnd = e => { events[side]!.push(e); };
      peers.push(p);
    }
    const both = peers as [Peer, Peer];
    play(link, both, ps => ps.every(p => p.app.session.match.phase === 'over'));
    run(link, both, 60);   // past the checkpoint: without it nothing settles
    for (const p of both) { expect(p.app.session.online.phase).toBe('playing'); expect(p.recorded).toEqual([]); }
    const sets = both[0].app.session.match.sets, winner: Side = sets[0] > sets[1] ? 0 : 1;
    return { link, net, peers: both, events, winner, loser: (1 - winner) as Side };
  }
  function run(link: FakeLink, peers: readonly Peer[], n: number): void {
    for (let i = 0; i < n; i++) { link.advance(); for (const p of peers) tickGame(p.app, p.deps); }
  }

  it.each(['winner', 'loser'] as const)('the %s leaves: both sides record the court result once, nobody a departure', who => {
    const d = decided(), leaver = d[who], stayer = (1 - leaver) as Side;
    expect(quitDeparture(d.peers[leaver].app.session)).toBeNull();
    onlineMatch(d.peers[leaver].app).leave();
    expect(d.peers[leaver].recorded).toEqual([d.winner]);
    expect(d.peers[leaver].app.session.online.phase).toBe('idle');
    run(d.link, [d.peers[stayer]], 20);
    expect(d.peers[stayer].recorded).toEqual([d.winner]);
    expect(d.peers[stayer].app.session.online).toMatchObject({ phase: 'ended', endReason: 'over', departureEnd: null, held: [] });
    expect(d.events).toEqual([[], []]);
  });

  it('a give-up of the finished match changes no result on either side', () => {
    const d = decided();
    expect(onlineMatch(d.peers[d.winner].app).giveUp()).toBe(true);
    run(d.link, d.peers, 20);
    for (const p of d.peers) {
      expect(p.recorded).toEqual([d.winner]);
      expect(p.app.session.online).toMatchObject({ phase: 'ended', endReason: 'over', departureEnd: null });
    }
    expect(d.events).toEqual([[], []]);
  });

  it.each([
    ['the opponent left its seat', { present: () => true, peerGone: () => true }],
    ['this side lost its seat', { present: () => false, peerGone: () => false }],
    ['both seats are still there', { present: () => true, peerGone: () => false }],
  ])('a link that stays lost records the court result once on both sides: %s', (_name, seat) => {
    const d = decided();
    let clock = 0;
    for (const p of d.peers) {
      Object.assign(p.app.session.online, seat, { now: () => clock });
      onlineMatch(p.app).linkLost();
      tickGame(p.app, p.deps);
      expect(p.recorded).toEqual([]);   // the link may still come back with the checkpoint
    }
    clock = RECONNECT_MS;
    for (const p of d.peers) {
      for (let i = 0; i < 3; i++) tickGame(p.app, p.deps);
      expect(p.recorded).toEqual([d.winner]);
      expect(p.app.session.online).toMatchObject({ phase: 'ended', endReason: 'over', departureEnd: null, reconnectSince: null });
    }
    expect(d.events).toEqual([[], []]);
  });

  it('the seat of a leaver hands in the finished log as a finished match, not as a departure', () => {
    const link = fakeLink({ seed: 5 }), ended = vi.fn<OnlineVerify['ended']>();
    const peers: [Peer, Peer] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    onlineMatch(peers[0].app).start({ result: result(), side: 0, channel: link.ends[0], build: 'b', verify: { confirmed() {}, idle() {}, ended } });
    for (const p of peers) p.app.session.match.score = [9, 0];
    play(link, peers, ps => ps[0]!.app.session.match.phase === 'over');
    expect(peers[0].app.session.online.phase).toBe('playing');
    const stepped = peers[0].app.session.online.runner!.stepped;
    onlineMatch(peers[0].app).leave();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0]![0]).toMatchObject({ leaving: false });
    expect(ended.mock.calls[0]![0].frames).toHaveLength(stepped);
  });

  it('a desync in the window still records nothing, also when the other side leaves after it', () => {
    const d = decided(), p = d.peers[d.loser], at = p.app.session.online.settleAt!;
    d.net.dropFinal = false;
    d.link.ends[d.winner].send({ t: 'checksum', tick: at, sum: (p.app.session.online.checkpoints.get(at)! ^ 1) >>> 0, inputs: 0 });
    run(d.link, [p], 20);
    expect(p.app.session.online.endReason).toBe('desync');
    onlineMatch(d.peers[d.winner].app).leave();
    run(d.link, [p], 20);
    expect(p.recorded).toEqual([]);
    expect(d.events[d.loser]).toEqual([]);
  });
});

describe('a leave in the same tick gap as the deciding inputs (#2775)', () => {
  const setup = () => {
    const link = fakeLink({ seed: 5, minLatency: 1, maxLatency: 1, jitter: 0 });   // ordered, as the real channel: the leave arrives last
    const peers: [Peer, Peer] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    const events: unknown[][] = [[], []];
    for (const side of [0, 1] as const) {
      peers[side].app.session.match.score = [9, 0];
      peers[side].deps.sinks.onMatchEnd = e => { events[side]!.push(e); };
    }
    return { link, peers, events };
  };
  const isOver = (p: Peer) => p.app.session.match.phase === 'over';
  /** The tick that decides this scripted match, and its winner. */
  const reference = (() => {
    const { link, peers } = setup();
    play(link, peers, ps => ps.every(isOver));
    const sets = peers[0].app.session.match.sets;
    return { decides: peers[0].app.session.online.runner!.stepped - 1, winner: (sets[0] > sets[1] ? 0 : 1) as Side };
  })();
  /**
   * The stayer's tab freezes after `stayerTicks` ticks while the leaver plays on until it confirmed the game over. Before that
   * the leaver waits at `leaverWaits` ticks, so the stayer can run ahead on predictions.
   */
  function frozen(leaver: Side, stayerTicks: number, leaverWaits: number) {
    const d = setup(), stay = d.peers[1 - leaver]!, go = d.peers[leaver]!;
    for (let i = 0; i < 30000 && ticks(stay) < stayerTicks; i++) {
      d.link.advance(); tickGame(stay.app, stay.deps);
      if (ticks(go) < leaverWaits) tickGame(go.app, go.deps);
    }
    expect(ticks(stay)).toBe(stayerTicks);
    d.link.advance(); d.link.advance();
    for (let i = 0; i < 30 && !isOver(go); i++) tickGame(go.app, go.deps);   // its frames stay in flight
    expect(isOver(go)).toBe(true);
    expect(isOver(stay)).toBe(false);
    return { ...d, stay, go };
  }
  const settled = (d: ReturnType<typeof frozen>) => {
    d.link.advance(); d.link.advance();
    for (let i = 0; i < 3; i++) tickGame(d.stay.app, d.stay.deps);
    expect(d.stay.app.session.online).toMatchObject({ phase: 'ended', endReason: 'over', departureEnd: null, held: [] });
    expect(d.stay.recorded).toEqual([reference.winner]);
    expect(d.events).toEqual([[], []]);
  };
  const { decides } = reference;
  const gaps = ([0, 1] as const).flatMap(leaver => [
    { leaver, gap: 'the stayer predicted past the deciding tick', stayerTicks: decides + 2, leaverWaits: decides - 4 },
    { leaver, gap: 'the stayer has not reached the deciding tick', stayerTicks: decides - 1, leaverWaits: Infinity },
  ]);

  it.each(gaps)('side $leaver leaves, $gap: both sides record the decided match', ({ leaver, stayerTicks, leaverWaits }) => {
    const d = frozen(leaver, stayerTicks, leaverWaits);
    onlineMatch(d.go.app).leave();
    expect(d.go.recorded).toEqual([reference.winner]);
    settled(d);
  });

  it.each(gaps)('side $leaver pauses and then leaves, $gap: still the decided match', ({ leaver, stayerTicks, leaverWaits }) => {
    const d = frozen(leaver, stayerTicks, leaverWaits);
    pauseGame(d.go.app, { openMenu() {} });
    onlineMatch(d.go.app).leave();
    settled(d);
  });

  it.each(gaps)('side $leaver gives up, $gap: still the decided match', ({ leaver, stayerTicks, leaverWaits }) => {
    const d = frozen(leaver, stayerTicks, leaverWaits);
    expect(onlineMatch(d.go.app).giveUp()).toBe(true);
    settled(d);
  });

  it.each([
    ['the opponent left its seat', { present: () => true, peerGone: () => true }],
    ['this side lost its seat', { present: () => false, peerGone: () => false }],
    ['both seats are still there', { present: () => true, peerGone: () => false }],
  ])('the link is lost for good right after the deciding inputs: the decided match (%s)', (_name, seat) => {
    const d = frozen(0, decides - 1, Infinity), o = d.stay.app.session.online;
    let clock = 0;
    d.link.advance(); d.link.advance();
    Object.assign(o, seat, { now: () => clock });
    onlineMatch(d.stay.app).linkLost();
    tickGame(d.stay.app, d.stay.deps);
    expect(o.phase).toBe('reconnecting');
    clock = RECONNECT_MS;
    settled(d);
  });

  it('this side quits with the deciding inputs buffered: the decided match, no departure', () => {
    const d = frozen(0, decides - 1, Infinity);
    d.link.advance(); d.link.advance();
    expect(isOver(d.stay)).toBe(false);
    expect(quitDeparture(d.stay.app.session)).toBeNull();
    onlineMatch(d.stay.app).leave();
    expect(d.stay.recorded).toEqual([reference.winner]);
  });

  it.each([0, 1] as const)('side %i leaves with buffered inputs that decide nothing: the departure of #2707, on the last confirmed state', leaver => {
    const d = setup(), stay = d.peers[1 - leaver]!, go = d.peers[leaver]!;
    play(d.link, d.peers, ps => ps.every(p => ticks(p) >= decides - 40));
    for (let i = 0; i < 6; i++) tickGame(go.app, go.deps);
    const before = stay.app.session.online.runner!.confirmedTicks;
    onlineMatch(go.app).leave();
    d.link.advance();
    expect(stay.app.session.online.runner!.confirmedTicks).toBeGreaterThan(before);
    tickGame(stay.app, stay.deps);
    expect(stay.app.session.online).toMatchObject({ phase: 'ended', endReason: 'left', departureEnd: { winner: 1 - leaver } });
    expect(stay.recorded).toEqual([]);
    expect(d.events[1 - leaver]).toEqual([expect.objectContaining({ kind: 'departure' })]);
  });
});
