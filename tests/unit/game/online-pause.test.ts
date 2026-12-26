import { createFxState } from '../../../src/fx/state';
import type { OnlineEvent } from '../../../src/game/online-terminal';
import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { PAUSE_ABANDON_MS, RECONNECT_MS } from '../../../src/config/net';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { onlineMatch } from '../../../src/game/online-match';
import { gameOver, nameOf, pauseGame, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { unpack } from '../../../src/net/input-batch';
import type { Channel } from '../../../src/net/channel';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchStats, Side } from '../../../src/sim/types';
import { fakeLink, handChannel, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const FRAME_MS = 1000 / 60;

/** A link the test can sever: while severed nothing crosses in either direction, and what was in flight is gone. */
function severable(link: FakeLink): { link: FakeLink; sever(): void } {
  let alive = true;
  const wrap = (end: Channel): Channel => ({
    send: msg => { if (alive) end.send(msg); },
    onMessage: cb => end.onMessage(msg => { if (alive) cb(msg); }),
  });
  return { link: { ends: [wrap(link.ends[0]), wrap(link.ends[1])], advance: () => link.advance() }, sever() { alive = false; } };
}

interface Peer { app: AppState; deps: TickDeps; recorded: number[]; forfeits: number[] }
interface Duel { peers: [Peer, Peer]; clock: { ms: number }; net: { advance(): void }; sever(): void; step(n?: number): void; ticks(p: Peer): number }

function duel(seed = 3, origins: [number, number] = [0, 0], duplicate = 0, transport?: FakeLink): Duel {
  const clock = { ms: 0 };
  const raw = transport ?? fakeLink({ seed, minLatency: 1, maxLatency: 3, duplicate });
  const s = severable(raw);
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) });
    const recorded: number[] = [], forfeits: number[] = [];
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: () => false,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onMatchEnd: (e: OnlineEvent) => { if (e.kind === 'forfeit') forfeits.push(e.winner); },
      onGameOver: (w: Side) => gameOver(app, w, app.session.match.stats as MatchStats, {
        burstConfetti() {}, buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame: w2 => { recorded.push(w2); },
      }),
      hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    let n = 0;
    const deps: TickDeps = { rng: seededRng(99), controls: () => { const t = n++; const right = (t + side * 37) % 90 < 45; return [{ ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 }, IDLE]; }, updateDecor() {}, sinks };
    onlineMatch(app).start({ result: HS, side, channel: s.link.ends[side], build: 'b', now: () => clock.ms + origins[side] });
    return { app, deps, recorded, forfeits };
  }) as [Peer, Peer];
  const ticks = (p: Peer) => p.app.session.online.runner?.ticks ?? 0;
  const self: Duel = {
    peers, clock, net: raw, sever: s.sever, ticks,
    step(n = 1) { for (let i = 0; i < n; i++) { clock.ms += FRAME_MS; self.net.advance(); for (const p of peers) tickGame(p.app, p.deps); } },
  };
  return self;
}
const phase = (p: Peer) => p.app.session.online.phase;

/** Select individual wire packets so ordering regressions do not depend on a random seed. */
function queuedLink() {
  const ends = [handChannel(), handChannel()] as const;
  const deliver = (from: Side, pick: (msg: Parameters<Channel['send']>[0]) => boolean): void => {
    const index = ends[from].sent.findIndex(pick);
    expect(index, 'expected packet in flight').toBeGreaterThanOrEqual(0);
    ends[1 - from]!.deliver(ends[from].sent.splice(index, 1)[0]!);
  };
  const link: FakeLink = {
    ends: [ends[0], ends[1]],
    advance() {
      const batches = ends.map(end => end.sent.splice(0));
      for (const from of [0, 1] as const) for (const msg of batches[from]!) ends[1 - from]!.deliver(msg);
    },
  };
  return { ...link, deliver };
}

describe('222 reordered recovery', () => {
  it.each([false, true])('retries guest intent delivered before host opening sync (multiple changes=%s)', multiple => {
    const d = duel(140, [800_000, 2_000]);
    const pump = () => { for (let n = 0; n < 40; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    const [host, guest] = d.peers;
    onlineMatch(guest.app).pause('menu'); pump();
    d.clock.ms = 20_000; pump(); d.sever();
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.clock.ms = 30_000;
    const fresh = queuedLink(); d.net = fresh;
    for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(fresh.ends[side]);
    onlineMatch(guest.app).resume();
    if (multiple) { onlineMatch(guest.app).pause('focus'); onlineMatch(guest.app).resume(); }
    fresh.deliver(0, msg => msg.t === 'pause-sync');
    // The guest believes the new link is ready before the host has received its opening sync.
    fresh.deliver(1, msg => msg.t === 'pause-intent');
    fresh.deliver(1, msg => msg.t === 'pause-sync' && !msg.reply);
    pump();
    expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
    expect(d.peers.map(p => onlineMatch(p.app).view())).toMatchObject([{ pauseRemote: null, pauseHeld: false }, { pauseRemote: null, pauseHeld: false }]);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft[1])).toEqual([10, 10]);
    d.clock.ms += 90_000; pump();
    expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
    const target = Math.max(d.ticks(host), d.ticks(guest)) + 1000;
    for (let n = 0; n < 10_000 && d.peers.some(p => d.ticks(p) < target); n++) d.step();
    expect(d.peers.every(p => d.ticks(p) >= target)).toBe(true);
    const checkpoint = Math.floor(target / 30) * 30 - 1;
    expect(host.app.session.online.checkpoints.get(checkpoint)).toBeDefined();
    expect(host.app.session.online.checkpoints.get(checkpoint)).toBe(guest.app.session.online.checkpoints.get(checkpoint));
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
  });
});

describe('222 reordered live transitions', () => {
  it.each([false, true])('keeps resume before re-pause and restarts only the continuous deadline (reconnected=%s)', reconnected => {
    const wire = queuedLink();
    const d = duel(141, [800_000, 2_000], 0, wire);
    const pump = () => { for (let n = 0; n < 40; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    const guest = d.peers[1];
    onlineMatch(guest.app).pause('menu'); pump();
    let activeWire = wire, next = 2, pauseStart = 20_000;
    if (reconnected) {
      d.clock.ms = 20_000; pump(); d.sever();
      for (const p of d.peers) onlineMatch(p.app).linkLost();
      // Offline versions are reconciled by the opening checkpoint, not replayed as live time.
      onlineMatch(guest.app).resume(); onlineMatch(guest.app).pause('menu');
      d.clock.ms = 30_000;
      activeWire = queuedLink(); d.net = activeWire;
      for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(activeWire.ends[side]);
      pump();
      expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft[1])).toEqual([10, 10]);
      next = 4; pauseStart = 50_000;
    }
    d.clock.ms = pauseStart;
    onlineMatch(guest.app).resume(); onlineMatch(guest.app).pause('menu');
    activeWire.deliver(1, msg => msg.t === 'pause-intent' && msg.seq === next + 1);
    activeWire.deliver(1, msg => msg.t === 'pause-intent' && msg.seq === next);
    pump();
    // The former deadline is only 40 seconds into the second continuous pause.
    d.clock.ms = pauseStart + 40_000; pump();
    expect(d.peers.map(phase)).toEqual(['paused-remote', 'paused-local']);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
    expect(d.peers.map(p => p.app.session.online.pauseLeft)).toEqual([20, 20]);
    // The total account remains consumed even though the continuous clock restarted.
    expect(d.peers[0].app.session.online.canEndPause).toBe(true);
    d.clock.ms = pauseStart + 59_999; pump();
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
    d.clock.ms = pauseStart + 60_000; pump();
    expect(d.peers.map(p => p.forfeits)).toEqual([[0], [0]]);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  });
});

describe('mirrored pause (AC-1)', () => {
  it.each([['menu'], ['focus']] as const)('A pauses (%s): B waits with the reason, both runners stand, match.phase is never paused', reason => {
    const d = duel();
    const [a, b] = d.peers;
    d.step(200);
    const phases = new Set<string>();
    onlineMatch(a.app).pause(reason);
    expect(phase(a)).toBe('paused-local');
    for (let i = 0; i < 60; i++) { d.step(); for (const p of d.peers) phases.add(p.app.session.match.phase); }
    expect(phase(b)).toBe('paused-remote');
    expect(b.app.session.online.pauseRemote).toBe(reason);
    const frozen = [d.ticks(a), d.ticks(b)];
    d.step(120);
    expect([d.ticks(a), d.ticks(b)]).toEqual(frozen);
    expect(Math.abs(d.ticks(a) - d.ticks(b))).toBeLessThanOrEqual(HS.delay + 3);
    expect(phases.has('paused')).toBe(false);
  });
  it('the focus pause of the game pauses A with the reason focus and B waits with it', () => {
    const d = duel(2);
    const [a, b] = d.peers;
    d.step(200);
    pauseGame(a.app, { openMenu() {} }, 'focus');
    d.step(60);
    expect(a.app.session.online.pauseLocal).toBe('focus');
    expect(b.app.session.online.pauseRemote).toBe('focus');
    expect(phase(b)).toBe('paused-remote');
  });
});

describe('resume (AC-2)', () => {
  it('both go on and agree on the checksum after 1000 ticks', () => {
    const d = duel(4);
    const [a, b] = d.peers;
    d.step(100); onlineMatch(a.app).pause('menu'); d.step(100); onlineMatch(a.app).resume();
    for (let i = 0; i < 20000 && (d.ticks(a) < 1000 || d.ticks(b) < 1000); i++) d.step();
    expect(phase(a)).toBe('playing'); expect(phase(b)).toBe('playing');
    const at = Math.min(d.ticks(a), d.ticks(b)) - 1;
    expect(at).toBeGreaterThanOrEqual(999);
    expect(a.app.session.online.checkpoints.get(989)).toBe(b.app.session.online.checkpoints.get(989));
    expect(a.app.session.online.checkpoints.get(989)).toBeDefined();
  });
  it('if both paused, it goes on only after both resumed', () => {
    const d = duel(5);
    const [a, b] = d.peers;
    d.step(100); onlineMatch(a.app).pause('menu'); onlineMatch(b.app).pause('focus'); d.step(100);
    onlineMatch(a.app).resume(); d.step(200);
    const stuck = d.ticks(a);
    d.step(100);
    expect(d.ticks(a)).toBe(stuck);
    expect(phase(b)).toBe('paused-local');
    onlineMatch(b.app).resume(); d.step(200);
    expect(d.ticks(a)).toBeGreaterThan(stuck);
    expect([phase(a), phase(b)]).toEqual(['playing', 'playing']);
  });
});

describe('60 s pause (AC-3)', () => {
  it('59 999 ms is fine, a resume at that moment wins', () => {
    const d = duel(6);
    const [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    d.step(100); onlineMatch(a.app).pause('menu'); d.step(5);
    d.clock.ms = a.app.session.online.pauseSince! + PAUSE_ABANDON_MS - 1 - FRAME_MS; d.step();   // the tick sees exactly 59 999 ms
    expect(phase(b)).toBe('paused-remote');
    onlineMatch(a.app).resume(); d.step(100);
    expect([phase(a), phase(b)]).toEqual(['playing', 'playing']);
  });
  it('at 60 000 ms both agree a forfeit and record only its separate path', () => {
    const d = duel(7);
    const [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [9, 0];
    d.step(100); onlineMatch(a.app).pause('menu'); d.step(5);
    d.clock.ms = b.app.session.online.pauseSince! + PAUSE_ABANDON_MS - FRAME_MS; d.step(); d.step(30);   // threshold, then the ordered agreement crosses the delayed link
    expect(b.app.session.online.endReason).toBe('forfeit');
    expect(phase(b)).toBe('ended');
    expect(phase(a)).toBe('ended');
    expect(a.app.session.online.endReason).toBe('forfeit');
    expect([a.recorded, b.recorded]).toEqual([[], []]);
    for (const p of d.peers) expect(p.app.session.online.message).not.toBe('');
  });
});

describe('reconnect (AC-4, AC-5)', () => {
  /** Counts, per side, the `input` ticks that reach it over the new link, and how many of them it had already heard. */
  function spy(end: Channel, heard: { seen: Set<number>; repeats: number }): Channel {
    return {
      send: msg => end.send(msg),
      onMessage: cb => end.onMessage(msg => {
        for (const m of unpack(msg)) if (m.t === 'input') { if (heard.seen.has(m.tick)) heard.repeats++; else heard.seen.add(m.tick); }
        cb(msg);
      }),
    };
  }
  function reconnect(seed: number, firstLost: 0 | 1): Duel & { fresh: FakeLink; heard: [{ seen: Set<number>; repeats: number }, { seen: Set<number>; repeats: number }] } {
    const d = duel(seed);
    d.step(300);
    d.sever();
    onlineMatch(d.peers[firstLost].app).linkLost();
    d.step(60);
    onlineMatch(d.peers[1 - firstLost].app).linkLost();
    d.step(60);
    expect(d.peers.map(phase)).toEqual(['reconnecting', 'reconnecting']);
    d.clock.ms += 9900 - 120 * FRAME_MS;
    d.step();
    const fresh = fakeLink({ seed: seed + 100, minLatency: 1, maxLatency: 3 });
    d.net = fresh;
    const heard: [{ seen: Set<number>; repeats: number }, { seen: Set<number>; repeats: number }] = [{ seen: new Set(), repeats: 0 }, { seen: new Set(), repeats: 0 }];
    onlineMatch(d.peers[0].app).linkRestored(spy(fresh.ends[0], heard[0]));
    onlineMatch(d.peers[1].app).linkRestored(spy(fresh.ends[1], heard[1]));
    return Object.assign(d, { fresh, heard });
  }
  it.each([[0], [1]] as const)('the link of side %i drops, messages are lost, a new link at 9 900 ms: the gap is filled and checksums agree after 1000 resumed ticks', side => {
    const d = reconnect(8 + side, side);
    const [a, b] = d.peers;
    for (let i = 0; i < 20000 && (d.ticks(a) < 1400 || d.ticks(b) < 1400); i++) d.step();
    expect(d.ticks(a)).toBeGreaterThanOrEqual(1400);
    expect([phase(a), phase(b)]).toEqual(['playing', 'playing']);
    expect(a.app.session.match.phase).not.toBe('paused');
    const tick = 1379;
    expect(a.app.session.online.checkpoints.get(tick)).toBeDefined();
    expect(a.app.session.online.checkpoints.get(tick)).toBe(b.app.session.online.checkpoints.get(tick));
    expect(checksumMatch(a.app.session.match)).toBeDefined();
  });
  it('frames sent twice after the restore change nothing', () => {
    const d = reconnect(12, 0);
    const [a, b] = d.peers;
    d.step(60);   // the first sync and its resend have crossed
    expect(phase(a)).toBe('playing');
    const before = d.heard.map(h => h.repeats);
    // Each side says where it is a second time: the other one resends what it already sent.
    for (const p of d.peers) { const o = p.app.session.online; o.channel!.send({ t: 'sync', match: o.seed, next: o.runner!.ticks, remoteNext: o.lockstep!.remoteNext, verified: o.runner!.verifiedThrough }); }
    d.step(30);
    expect(d.heard[0].repeats).toBeGreaterThan(before[0]);
    expect(d.heard[1].repeats).toBeGreaterThan(before[1]);
    for (let i = 0; i < 20000 && (d.ticks(a) < 1000 || d.ticks(b) < 1000); i++) d.step();
    expect(a.app.session.online.checkpoints.get(989)).toBe(b.app.session.online.checkpoints.get(989));
    expect(a.app.session.online.checkpoints.get(989)).toBeDefined();
    expect([phase(a), phase(b)]).toEqual(['playing', 'playing']);
  });
  it('with no new link after 60 000 ms both end disconnected, nothing recorded', () => {
    const d = duel(14);
    for (const p of d.peers) p.app.session.match.score = [9, 0];
    d.step(100); d.sever();
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    const t0 = d.clock.ms;
    d.clock.ms = t0 + RECONNECT_MS - 1 - FRAME_MS; d.step();
    expect(d.peers.map(phase)).toEqual(['reconnecting', 'reconnecting']);
    d.clock.ms = t0 + RECONNECT_MS - FRAME_MS; d.step();
    for (const p of d.peers) { expect([phase(p), p.app.session.online.endReason, p.recorded]).toEqual(['ended', 'disconnected', []]); }
  });
  it('reconciles a guest resume and later pause changes made before reconnect sync arrives', () => {
    const d = duel(16);
    const [host, guest] = d.peers;
    // Inject the fixture before either canonical head can cross a checkpoint.
    host.app.session.match.score = [1, 0]; guest.app.session.match.score = [1, 0];
    d.step(120);
    onlineMatch(guest.app).pause('menu'); d.step(30);
    d.sever();
    d.clock.ms = 20000;
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.clock.ms = 30000;
    const fresh = fakeLink({ seed: 116, minLatency: 1, maxLatency: 2 });
    const held: unknown[] = [];
    const holdSync = (end: Channel): Channel => ({
      send: msg => { if (msg.t === 'pause-sync') held.push({ side: fresh.ends.indexOf(end as FakeLink['ends'][number]), msg }); else end.send(msg); },
      onMessage: cb => end.onMessage(cb),
    });
    onlineMatch(host.app).linkRestored(holdSync(fresh.ends[0]));
    onlineMatch(guest.app).linkRestored(holdSync(fresh.ends[1]));
    onlineMatch(guest.app).resume();
    onlineMatch(guest.app).pause('focus');
    onlineMatch(guest.app).resume();
    for (const item of held as { side: number; msg: Parameters<Channel['send']>[0] }[]) fresh.ends[item.side]!.send(item.msg);
    for (let i = 0; i < 10000 && (d.ticks(host) < 1000 || d.ticks(guest) < 1000); i++) {
      d.clock.ms += FRAME_MS; fresh.advance(); tickGame(host.app, host.deps); tickGame(guest.app, guest.deps);
    }
    expect([phase(host), phase(guest)]).toEqual(['playing', 'playing']);
    for (const p of [host, guest]) expect(onlineMatch(p.app).view()).toMatchObject({ pauseRemote: null, pauseHeld: false });
    expect(host.app.session.online.checkpoints.get(989)).toBe(guest.app.session.online.checkpoints.get(989));
    expect(host.app.session.online.checkpoints.get(989)).toBeDefined();
  });
  it.each([['confirmed scoreless', false], ['after a point', true]] as const)(
    'a delayed reconnect sync cannot cross the %s deadline when only the guest ticks', (_label, scored) => {
      const d = duel(scored ? 18 : 17);
      const [host, guest] = d.peers;
      if (scored) for (const p of d.peers) p.app.session.match.score = [1, 0];
      d.step(120); onlineMatch(guest.app).pause('menu'); d.step(30);
      expect(onlineMatch(host.app).view().phase).toBe('paused-remote');   // the 15 s window below is the scoreless deadline
      d.sever(); d.clock.ms = 20000;
      for (const p of d.peers) onlineMatch(p.app).linkLost();
      const window = scored ? RECONNECT_MS : 15000;
      const deadline = d.clock.ms + window;
      d.clock.ms = deadline - 1;
      const fresh = fakeLink({ seed: scored ? 118 : 117, minLatency: 1, maxLatency: 2 });
      const held: { side: 0 | 1; msg: Parameters<Channel['send']>[0] }[] = [];
      const hold = (side: 0 | 1): Channel => ({
        send: msg => { if (msg.t === 'pause-sync') held.push({ side, msg }); else fresh.ends[side]!.send(msg); },
        onMessage: cb => fresh.ends[side]!.onMessage(cb),
      });
      onlineMatch(host.app).linkRestored(hold(0)); onlineMatch(guest.app).linkRestored(hold(1));
      d.clock.ms = deadline + 1;
      tickGame(guest.app, guest.deps); // model a suspended host animation loop
      expect(phase(guest)).toBe('ended');
      for (const item of held) fresh.ends[item.side]!.send(item.msg);
      for (let i = 0; i < 10; i++) fresh.advance();
      expect([phase(host), phase(guest)]).toEqual(['ended', 'ended']);
      expect(host.app.session.online.endReason).toBe('disconnected');
      expect(guest.app.session.online.endReason).toBe('disconnected');
      expect([host.recorded, guest.recorded]).toEqual([[], []]);
    },
  );
});

describe('giving up (AC-6)', () => {
  it('the other side ends left, without statistics', () => {
    const d = duel(15);
    const [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [9, 0];
    d.step(100); onlineMatch(a.app).pause('menu'); d.step(30);
    onlineMatch(a.app).leave();
    d.step(20);
    expect([phase(b), b.app.session.online.endReason, b.recorded]).toEqual(['ended', 'left', []]);
  });
});


describe('222 cumulative pause forfeit', () => {
  it('offers a scored end at 30 seconds accumulated across pauses and later sets', () => {
    const d = duel();
    const [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    d.step(10);
    onlineMatch(a.app).pause('menu'); d.step(10);
    const start = d.clock.ms;
    d.clock.ms = start + 20_000; onlineMatch(a.app).resume(); d.step(10);
    for (const p of d.peers) { p.app.session.match.score = [0, 0]; p.app.session.match.sets = [1, 0]; }
    onlineMatch(a.app).pause('focus'); d.step(10);
    d.clock.ms += 10_000; d.step(10);
    expect(b.app.session.online).toHaveProperty('canEndPause', true);
    const end = (app: AppState): void => onlineMatch(app).endPause();
    end(b.app); d.step(20);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
    expect(d.peers.map(p => p.app.session.online)).toEqual(expect.arrayContaining([
      expect.objectContaining({ forfeitWinner: 1 }),
    ]));
    expect(d.peers.map(p => p.recorded)).toEqual([[], []]);
    d.step(100); end(b.app); d.step(10);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
  });
});


describe('222 cumulative pause forfeit boundaries', () => {
  const pump = (d: Duel): void => { for (let n = 0; n < 40; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
  it.each([0, 1] as const)('side %i owns its 30-second account and the terminal result persists once', side => {
    const d = duel(55), paused = d.peers[side], active = d.peers[1 - side]!;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(paused.app).pause('menu'); pump(d);
    d.clock.ms = 29_999; pump(d);
    expect(active.app.session.online.canEndPause).toBe(false);
    onlineMatch(active.app).endPause(); pump(d);
    expect(active.forfeits).toEqual([]);
    d.clock.ms = 30_000; pump(d);
    expect(active.app.session.online.canEndPause).toBe(true);
    onlineMatch(active.app).endPause(); pump(d);
    onlineMatch(active.app).endPause(); pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1 - side], [1 - side]]);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  });
  it.each([false, true])('concurrent stale requests after both accounts expire cannot create opposing winners (reverse=%s)', reverse => {
    const d = duel(57), [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(a.app).pause('menu'); pump(d); d.clock.ms = 30_000; pump(d);
    onlineMatch(a.app).resume(); onlineMatch(b.app).pause('menu'); pump(d);
    d.clock.ms = 60_000; pump(d);
    // The guest resumes and pauses the host before those intents have crossed.
    onlineMatch(b.app).resume(); onlineMatch(a.app).pause('menu');
    for (const p of reverse ? [b, a] : [a, b]) onlineMatch(p.app).endPause();
    pump(d);
    onlineMatch(b.app).endPause(); pump(d);
    expect(a.forfeits).toEqual(b.forfeits);
    expect(a.forfeits.length).toBeLessThanOrEqual(1);
    expect(a.forfeits).not.toContain(0);
  });
});

describe('222 first point and simultaneous deadlines', () => {
  const pump = (d: Duel): void => { for (let n = 0; n < 40; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
  it('ends confirmed scoreless play at 15 seconds with no statistics', () => {
    const d = duel(), [a, b] = d.peers;
    onlineMatch(a.app).pause('menu'); pump(d);
    d.clock.ms = 14_999; pump(d);
    expect(d.peers.map(phase)).toEqual(['paused-local', 'paused-remote']);
    expect(b.app.session.online.pauseLeft).toBe(1);
    d.clock.ms = 15_000; pump(d);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['scoreless', 'scoreless']);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
  });
  it.each([0, 1] as const)('after a point, side %i forfeits at 60 seconds', side => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(d.peers[side].app).pause('focus'); pump(d);
    d.clock.ms = 59_999; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
    d.clock.ms = 60_000; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1 - side], [1 - side]]);
  });
  it('347 while both are paused the countdown holds and the match never ends on its own', () => {
    const d = duel();
    for (const p of d.peers) { p.app.session.match.score = [1, 0]; onlineMatch(p.app).pause('menu'); }
    pump(d); d.clock.ms = 30_000; pump(d);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft)).toEqual([[0, 0], [0, 0]]);
    expect(d.peers.map(p => p.app.session.online.canEndPause)).toEqual([false, false]);
    expect(d.peers.map(p => p.app.session.online.pauseHeld)).toEqual([true, true]);
    d.clock.ms = 600_000; pump(d);
    expect(d.peers.map(phase)).toEqual(['paused-local', 'paused-local']);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual([null, null]);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
  });
  it('347 scoreless: both paused hold past 15 seconds too', () => {
    const d = duel();
    for (const p of d.peers) onlineMatch(p.app).pause('menu');
    pump(d); d.clock.ms = 100_000; pump(d);
    expect(d.peers.map(phase)).toEqual(['paused-local', 'paused-local']);
  });
  it('347 the countdown continues for the side still paused once the other resumes, from where it froze', () => {
    const d = duel(), [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(a.app).pause('menu'); pump(d);
    d.clock.ms = 10_000; onlineMatch(b.app).pause('menu'); pump(d);   // a has 10 s on its clock, then the hold starts
    d.clock.ms = 100_000; pump(d);
    expect(b.app.session.online.pauseLeft).toBe(50);
    onlineMatch(b.app).resume(); pump(d);
    expect(d.peers.map(p => p.app.session.online.pauseHeld)).toEqual([false, false]);
    expect(a.app.session.online.pauseLeft).toBe(50);
    d.clock.ms = 149_999; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
    d.clock.ms = 150_000; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
  });
  it('point evidence on only the other peer prevents a false 15-second end', () => {
    const d = duel(), [a, b] = d.peers;
    b.app.session.match.score = [1, 0];
    onlineMatch(a.app).pause('menu'); pump(d);
    d.clock.ms = 15_000; pump(d);
    expect(d.peers.map(phase)).toEqual(['paused-local', 'paused-remote']);
    d.clock.ms = 60_000; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
  });
});


describe('222 reconnect deadline and accounting', () => {
  const pump = (d: Duel): void => { for (let n = 0; n < 40; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
  it('an ambiguous post-point disconnect gets 60 seconds, no additional pause charges, no statistics', () => {
    const d = duel(71, [800_000, 2_000]);
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(d.peers[0].app).pause('menu'); pump(d);
    d.clock.ms = 20_000; pump(d); d.sever();
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.clock.ms = 79_999; pump(d);
    expect(d.peers.map(phase)).toEqual(['reconnecting', 'reconnecting']);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft[0])).toEqual([10, 10]);
    d.clock.ms = 80_000; pump(d);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['disconnected', 'disconnected']);
    expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
  });
  it('a confirmed scoreless hold uses 15 seconds; an active unconfirmed state uses 60', () => {
    for (const confirmed of [true, false]) {
      const d = duel(72);
      if (confirmed) { onlineMatch(d.peers[0].app).pause('menu'); pump(d); }
      d.sever(); for (const p of d.peers) onlineMatch(p.app).linkLost();
      d.clock.ms = confirmed ? 14_999 : 59_999; pump(d);
      expect(d.peers.map(phase)).toEqual(['reconnecting', 'reconnecting']);
      d.clock.ms++; pump(d);
      expect(d.peers.map(phase)).toEqual(['ended', 'ended']);
      expect(d.peers.map(p => p.forfeits)).toEqual([[], []]);
    }
  });
  it('a reconnection after 40 seconds keeps the 20-second account and needs renewed confirmed pause time', () => {
    const d = duel(73);
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(d.peers[0].app).pause('menu'); pump(d);
    d.clock.ms = 20_000; pump(d); d.sever(); for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.clock.ms = 60_000;
    const fresh = fakeLink({ seed: 97, minLatency: 1, maxLatency: 3 }); d.net = fresh;
    for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(fresh.ends[side]);
    pump(d);
    expect(d.peers.map(phase)).toEqual(['paused-local', 'paused-remote']);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft[0])).toEqual([10, 10]);
    d.clock.ms = 69_999; pump(d); expect(d.peers[1].app.session.online.canEndPause).toBe(false);
    d.clock.ms = 70_000; pump(d); expect(d.peers[1].app.session.online.canEndPause).toBe(true);
  });
});


describe('282 AFK gate beside pause results', () => {
  it('a committed pause forfeit closes the AFK gate on both peers', () => {
    const d = duel(7);
    const [a, b] = d.peers;
    for (const p of d.peers) { p.app.session.match.score = [9, 0]; expect(p.app.session.online.terminal.beginAfk(1)).toBe(true); }
    d.step(100); onlineMatch(a.app).pause('menu'); d.step(5);
    d.clock.ms = b.app.session.online.pauseSince! + PAUSE_ABANDON_MS - FRAME_MS; d.step(); d.step(30);
    expect([phase(a), phase(b)]).toEqual(['ended', 'ended']);
    for (const p of d.peers) {
      expect(p.app.session.online.endReason).toBe('forfeit');
      expect(p.app.session.online.terminal.pending).toBeNull();
      expect(p.app.session.online.terminal.beginAfk(2)).toBe(false);
      expect(p.app.session.online.terminal.outcome).toBeNull();
    }
  });
});

describe('222 ordered controls and terminal races', () => {
  const pump = (d: Duel): void => { for (let n = 0; n < 60; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
  it('a real first point immediately before pause propagates before selecting the deadline', () => {
    const d = duel(85, [900_000, 7_000], 1);
    let scorer: Peer | undefined;
    for (let n = 0; n < 10_000 && !scorer; n++) {
      d.clock.ms += FRAME_MS; d.net.advance();
      for (const p of d.peers) {
        tickGame(p.app, p.deps);
        if (p.app.session.match.score.some(x => x > 0)) { scorer = p; onlineMatch(p.app).pause('focus'); break; }
      }
    }
    expect(scorer).toBeDefined(); pump(d);
    const start = d.clock.ms;
    d.clock.ms = start + 15_000; pump(d);
    expect(d.peers.every(p => phase(p).startsWith('paused'))).toBe(true);
    d.clock.ms = start + 60_000; pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1 - scorer!.app.session.online.side], [1 - scorer!.app.session.online.side]]);
  });
  it('duplicated terminals consume only the forfeit path and discard a held normal award', () => {
    const d = duel(86, [50_000, 0], 1);
    for (const p of d.peers) { p.app.session.match.score = [1, 0]; p.app.session.online.held = [{ kind: 'gameOver', winner: 0 }]; }
    onlineMatch(d.peers[0].app).pause('menu'); pump(d); d.clock.ms = 30_000; pump(d);
    onlineMatch(d.peers[1].app).endPause(); pump(d); pump(d);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
    expect(d.peers.map(p => p.recorded)).toEqual([[], []]);
  });
  it('lost resume is reconciled without resetting the account or attributing disconnection time', () => {
    const d = duel(87), [a, b] = d.peers;
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(b.app).pause('menu'); pump(d); d.clock.ms = 20_000; pump(d);
    onlineMatch(b.app).resume(); d.sever(); // resume is in flight and gets lost
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.clock.ms = 59_000;
    const fresh = fakeLink({ seed: 88, duplicate: 1 }); d.net = fresh;
    onlineMatch(a.app).linkRestored(fresh.ends[0]); onlineMatch(b.app).linkRestored(fresh.ends[1]); pump(d);
    expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft[1])).toEqual([10, 10]);
  });
  it('an old match end cannot kill a rematch, and new accounts start at 30 seconds', () => {
    const d = duel(89);
    for (const p of d.peers) p.app.session.match.score = [1, 0];
    onlineMatch(d.peers[0].app).pause('menu'); pump(d); d.clock.ms = 30_000; pump(d);
    onlineMatch(d.peers[1].app).endPause(); pump(d);
    const fresh = fakeLink({ seed: 90, duplicate: 1 }); d.net = fresh;
    for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).start({ result: { ...HS, seed: HS.seed + 1 }, side, channel: fresh.ends[side], build: 'b', now: () => d.clock.ms });
    fresh.ends[0].send({ t: 'leave', match: HS.seed });
    fresh.ends[0].send({ t: 'pause-commit', match: HS.seed, result: { id: 2, winner: 1, reason: 'forfeit' } });
    pump(d);
    expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
    expect(d.peers.map(p => p.app.session.online.pauseBudgetLeft)).toEqual([[30, 30], [30, 30]]);
    expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
  });
});


it('222 reconnect retries a lost opening sync and ignores old-channel traffic', () => {
  const d = duel(102, [500_000, 100]); d.step(300); d.sever();
  for (const p of d.peers) onlineMatch(p.app).linkLost();
  const fresh = fakeLink({ seed: 103 }); d.net = fresh;
  for (const side of [0, 1] as const) {
    let drop = true;
    const end = fresh.ends[side];
    onlineMatch(d.peers[side].app).linkRestored({ send: msg => { if (msg.t === 'pause-sync' && drop) { drop = false; return; } end.send(msg); }, onMessage: cb => end.onMessage(cb) });
  }
  for (let n = 0; n < 10000 && d.peers.some(p => d.ticks(p) < 1400); n++) d.step();
  expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
  const sums = d.peers.map(p => p.app.session.online.checkpoints.get(1379));
  expect(sums[0]).toBeDefined(); expect(sums[0]).toBe(sums[1]);
});

it('222 the waiting guest ends an expired host pause even while host animation ticks are suspended', () => {
  const d = duel(110), [host, guest] = d.peers;
  for (const p of d.peers) p.app.session.match.score = [1, 0];
  onlineMatch(host.app).pause('focus');
  for (let n = 0; n < 60; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); }
  d.clock.ms = 60_000;
  // Background tabs still receive channel events, even when requestAnimationFrame has stopped.
  for (let n = 0; n < 100; n++) { d.net.advance(); tickGame(guest.app, guest.deps); }
  expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  tickGame(host.app, host.deps);
  expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
});

it('222 reconnect replays an agreed terminal when the commit packet was lost', () => {
  const d = duel(120), [host, guest] = d.peers;
  const pump = () => { for (let n = 0; n < 60; n++) { d.net.advance(); for (const p of d.peers) tickGame(p.app, p.deps); } };
  for (const p of d.peers) p.app.session.match.score = [1, 0];
  const channel = host.app.session.online.channel!, send = channel.send;
  channel.send = msg => { if (msg.t !== 'pause-commit') send(msg); };
  onlineMatch(host.app).pause('menu'); pump(); d.clock.ms = 30_000; pump();
  onlineMatch(guest.app).endPause(); pump();
  expect(host.forfeits).toEqual([1]); expect(guest.forfeits).toEqual([]);
  d.sever(); for (const p of d.peers) onlineMatch(p.app).linkLost();
  d.clock.ms = 40_000;
  const fresh = fakeLink({ seed: 121, duplicate: 1 }); d.net = fresh;
  for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(fresh.ends[side]);
  pump(); pump();
  expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  expect(d.peers.map(p => p.forfeits)).toEqual([[1], [1]]);
});

it('222 a real first point lost before evidence exchange gets 60 seconds without a score', () => {
  const d = duel(130, [700_000, 2_000]);
  let first = false;
  for (let n = 0; n < 10_000 && !first; n++) {
    d.clock.ms += FRAME_MS; d.net.advance();
    for (const p of d.peers) {
      tickGame(p.app, p.deps);
      if (p.app.session.match.score.some(x => x > 0)) { first = true; break; }
    }
  }
  expect(first).toBe(true);
  expect(d.peers.map(p => p.app.session.match.score)).toContainEqual([0, 0]);
  d.sever(); for (const p of d.peers) onlineMatch(p.app).linkLost();
  const start = d.clock.ms;
  d.clock.ms = start + 59_999;
  for (const p of d.peers) tickGame(p.app, p.deps);
  expect(d.peers.map(phase)).toEqual(['reconnecting', 'reconnecting']);
  d.clock.ms = start + 60_000;
  for (const p of d.peers) tickGame(p.app, p.deps);
  expect(d.peers.map(p => [p.app.session.online.endReason, p.forfeits, p.recorded])).toEqual([['disconnected', [], []], ['disconnected', [], []]]);
});

it('260 reconnect requests missing actual inputs below the presentation head', () => {
  const wire = queuedLink(), d = duel(260, [0, 0], 0, wire);
  // Initial control agreement, then withhold all inputs until both preview heads reach the cap.
  d.step(5);
  for (let i = 0; i < 12; i++) for (const p of d.peers) tickGame(p.app, p.deps);
  const heads = d.peers.map(p => [p.app.session.online.runner!.ticks, p.app.session.online.runner!.confirmedTicks]);
  expect(heads.some(([shown, confirmed]) => shown > confirmed)).toBe(true);
  d.sever(); for (const p of d.peers) onlineMatch(p.app).linkLost();
  const fresh = queuedLink(); d.net = fresh;
  for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(fresh.ends[side]);
  d.step(100);
  expect(d.peers.map(phase)).toEqual(['playing', 'playing']);
  expect(d.peers.every((p, i) => p.app.session.online.runner!.confirmedTicks > heads[i]![0]), 'reconnect must resend missing actual input below presentation head').toBe(true);
  expect(d.peers.map(p => p.app.session.online.lockstep!.state)).not.toContain('desync');
});

it('260 explicit pause holds both unequal heads, including arriving actual inputs', () => {
  const wire = queuedLink(), d = duel(260, [0, 0], 0, wire), p = d.peers[0];
  d.step(5);
  for (let i = 0; i < 6; i++) tickGame(p.app, p.deps);
  const r = p.app.session.online.runner!;
  expect(r.ticks).toBeGreaterThan(r.confirmedTicks);
  onlineMatch(p.app).pause('focus');
  const heads = [r.ticks, r.confirmedTicks], ball = { ...r.preview.ball };
  d.step(20);
  expect([r.ticks, r.confirmedTicks]).toEqual(heads); expect(r.preview.ball).toEqual(ball);
  onlineMatch(p.app).resume(); d.step(30);
  expect(r.confirmedTicks).toBeGreaterThan(heads[1]!);
});

it.each([false, true])('260 a speculative point never changes the existing reconnect rule (confirmed pause=%s)', paused => {
  const wire = queuedLink(), d = duel(260, [0, 0], 0, wire), p = d.peers[0];
  d.step(5);
  for (let n = 0; n < 12; n++) tickGame(p.app, p.deps);
  const m = p.app.session.match, o = p.app.session.online;
  m.phase = 'play'; Object.assign(m.ball, { x: 750, y: 499, vx: 0, vy: 5 });
  tickGame(p.app, p.deps);
  expect(o.runner!.preview.score.some(n => n > 0)).toBe(true);
  expect(m.score).toEqual([0, 0]);
  if (paused) { onlineMatch(p.app).pause('menu'); d.step(10); }
  onlineMatch(p.app).linkLost();
  expect(o.reconnectWindow).toBe(paused ? 15_000 : 60_000);
  expect(p.recorded).toEqual([]); expect(p.forfeits).toEqual([]);
});
