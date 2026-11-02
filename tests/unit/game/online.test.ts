import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { leaveOnline, onlineColors, onlineProfileAt, startOnline } from '../../../src/game/online';
import { gameOver, matchConfig, nameOf, pauseGame, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchStats, Side } from '../../../src/sim/types';
import type { Profile } from '../../../src/storage/types';
import { fakeLink, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string, skin = 'bumps'): Cosmetics => ({ name, color, skin: { id: skin, parts: [] } });
const result = (o: Partial<HandshakeResult> = {}): HandshakeResult =>
  ({ rules: RULES, seed: 4242, ballStyle: 5, delay: 3, cosmetics: [cos('Hanna', 'Orange', 'crown'), cos('Gus', 'Blau')], ...o });

interface Peer { app: AppState; deps: TickDeps; recorded: number[]; frames: () => InputFrame; hold: { frame: InputFrame; tick: number } }

function peer(side: Side, link: FakeLink, hs = result(), script: (tick: number) => InputFrame = () => IDLE): Peer {
  const app = createAppState({ rng: seededRng(side + 1), ballStyleCount: 14 });
  const recorded: number[] = [];
  const hold = { frame: IDLE, tick: 0 };
  const sinks = {
    hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5,
    blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
    onGameOver: (w: Side) => gameOver(app, w, app.session.match.stats as MatchStats, {
      burstConfetti() {}, buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame: w2 => { recorded.push(w2); },
    }),
    hitSound() {}, wallSound() {}, netSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
    buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
  } as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(99), controls: () => [script(hold.tick++), IDLE], updateDecor() {}, sinks };
  startOnline(app, { result: hs, side, channel: link.ends[side] });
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

describe('online match from a handshake (AC-1, AC-2)', () => {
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
    expect(checksumMatch(host.app.session.match)).toBe(checksumMatch(guest.app.session.match));
    expect(host.app.session.online.phase).toBe('playing');
  });
  it('leaves the local rules untouched', () => {
    const link = fakeLink({ seed: 1 });
    const guest = peer(1, link);
    const s = guest.app.session;
    s.level = 2; s.custom.on = true; s.turbo = false; s.setsMode = 1;
    const before = structuredClone({ level: s.level, custom: s.custom, turbo: s.turbo, setsMode: s.setsMode });
    startOnline(guest.app, { result: result(), side: 1, channel: link.ends[1] });
    leaveOnline(guest.app);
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
      expect(p.app.session.ballStyle).toBe(5);
    }
  });
  it('an unknown guest colour counts as taken', () => {
    expect(onlineColors([cos('a', 'Blau'), cos('b', 'Nope')])).toEqual(['Blau', 'Orange']);
    expect(onlineColors([cos('a', 'Orange'), cos('b', 'Blau')])).toEqual(['Orange', 'Blau']);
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
  it('a finished game is recorded once per side, with the same winner, and the match ends with reason over', () => {
    const link = fakeLink({ seed: 5 });
    const [host, guest] = [peer(0, link, result(), script(0)), peer(1, link, result(), script(1))];
    for (const p of [host, guest]) { p.app.session.match.score = [9, 0]; }
    play(link, [host, guest], ps => ps.every(p => p.app.session.online.phase === 'ended'));
    expect(host.recorded).toHaveLength(1);
    expect(guest.recorded).toEqual(host.recorded);
    expect(host.app.session.online.endReason).toBe('over');
    expect(host.app.session.match.phase).toBe('over');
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

describe('pause and game over (AC-6)', () => {
  it('pauseGame does nothing online', () => {
    const link = fakeLink({ seed: 1 });
    const p = peer(0, link);
    let opened = 0;
    pauseGame(p.app, { openMenu: () => { opened++; } });
    expect(p.app.session.match.phase).toBe('countdown');
    expect(opened).toBe(0);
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
  it("the guest's side-0 device moves the figure on side 1", () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
    const right: InputFrame = { ...IDLE, right: true, axis: 1 };
    const [host, guest] = [peer(0, link), peer(1, link, result(), () => right)];
    const x0 = guest.app.session.match.blobs[1].x, h0 = host.app.session.match.blobs[0].x;
    play(link, [host, guest], ps => ps.every(p => ticks(p) >= 100));
    for (const p of [host, guest]) {
      expect(p.app.session.match.blobs[1].x).toBeGreaterThan(x0);
      expect(p.app.session.match.blobs[0].x).toBe(h0);
    }
  });
});
