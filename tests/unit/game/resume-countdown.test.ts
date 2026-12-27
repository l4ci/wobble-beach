import { afterEach, describe, expect, it } from 'vitest';
import { PAUSE_BUDGET_MS } from '../../../src/config/net';
import { CUSTOM_DEFAULT, type GameMode, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createPauseControl } from '../../../src/game/online-control';
import { installOnlineKit, onlineMatch, type OnlineKit } from '../../../src/game/online-match';
import { nameOf, newGame, pauseGame, resumeGame, tickGame, toMainMenu, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { createLockstep } from '../../../src/net/lockstep';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { createRunner } from '../../../src/net/runner';
import { switchChannel } from '../../../src/net/switch-channel';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Phase, Side } from '../../../src/sim/types';
import { fakeLink, type FakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RIGHT: InputFrame = { ...IDLE, right: true, axis: 1, jump: true, jumpPressed: true };
/** Two seconds at normal speed. */
const HOLD = 120;

function world(app: AppState, still = false) {
  const sounds: number[] = [];
  let sampled = 0, frame = IDLE;
  const quiet = new Proxy({}, { get: () => () => {} });
  const sinks = Object.assign(Object.create(quiet) as object, {
    hud: app.session.hud, faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: () => false, matchPoint: () => false,
    blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i), countdownSound: (n: number) => { sounds.push(n); },
  }) as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(5), controls: () => { sampled++; return [frame, IDLE]; }, updateDecor() {}, sinks, reducedMotion: () => still };
  return { deps, sounds, press(f: InputFrame) { frame = f; }, get sampled() { return sampled; }, tick(n = 1) { for (let i = 0; i < n; i++) tickGame(app, deps); } };
}
function local(mode: GameMode = 'bot', still = false) {
  const rng = seededRng(1), app = createAppState({ createFxState, rng });
  app.session.mode = mode; app.session.devs = ['wasd', 'arrows'];
  const deps = { rng, profileOf: () => null, openMenu() {}, closeMenu() {}, recordBotWatchTime() {} };
  newGame(app, deps);
  const w = world(app, still);
  const until = (phase: Phase): void => { for (let i = 0; i < 5000 && app.session.match.phase !== phase; i++) w.tick(); expect(app.session.match.phase).toBe(phase); };
  return { app, s: app.session, w, deps, until, pause: () => pauseGame(app, deps), resume: () => resumeGame(app, deps) };
}
const shown = (app: AppState): string | null => app.session.hud.zoomFx?.text ?? null;

describe('3, 2, 1 after a local pause (#2966)', () => {
  it.each(['bot', '2p'] as const)('%s: the match stands for two seconds and then goes on from the same state', mode => {
    const g = local(mode); g.until('play'); g.w.tick(10);
    const text = shown(g.app);
    g.pause(); g.w.tick(30);
    g.resume();
    const before = checksumMatch(g.s.match), frame = g.s.match.frame, seen: (string | null)[] = [];
    for (let i = 0; i < HOLD; i++) { g.w.tick(); seen.push(shown(g.app)); }
    expect([...new Set(seen.slice(0, HOLD - 1))]).toEqual(['3', '2', '1']);
    expect(seen.filter(n => n === '3')).toHaveLength(HOLD / 3);
    expect(checksumMatch(g.s.match)).toBe(before); expect(g.s.match.frame).toBe(frame);
    expect(g.w.sounds.slice(-3)).toEqual([3, 2, 1]);
    g.w.tick();
    expect(g.s.match.frame).toBe(frame + 1); expect(shown(g.app)).toBe(text);
  });
  it('lasts two seconds at a changed match speed too', () => {
    const g = local(); g.s.custom = { ...CUSTOM_DEFAULT, on: true, speed: 1.5 }; g.until('play');
    g.pause(); g.resume();
    const frame = g.s.match.frame;
    g.w.tick(HOLD * 1.5); expect(g.s.match.frame).toBe(frame);
    g.w.tick(); expect(g.s.match.frame).toBe(frame + 1);
  });
  it('plays the same match as one that was never paused, with the same recorded inputs', () => {
    const plain = local(), paused = local();
    for (const g of [plain, paused]) { g.until('play'); g.w.tick(20); }
    paused.pause(); paused.w.tick(50); paused.resume(); paused.w.tick(HOLD);
    for (const g of [plain, paused]) { g.w.press(RIGHT); g.w.tick(40); }
    expect(checksumMatch(paused.s.match)).toBe(checksumMatch(plain.s.match));
    expect(paused.s.match.playSeconds).toBe(plain.s.match.playSeconds);
  });
  it('input during it moves nobody, and every sample is taken so that no jump waits for the start', () => {
    const g = local(); g.until('play'); g.pause(); g.resume();
    const x = g.s.match.blobs[0].x, before = g.w.sampled;
    g.w.press(RIGHT); g.w.tick(HOLD);
    expect(g.s.match.blobs[0].x).toBe(x); expect(g.w.sampled - before).toBe(HOLD);
    g.w.tick(3); expect(g.s.match.blobs[0].x).toBeGreaterThan(x);
  });
  it('a pause during it goes back to the pause, and the next Resume starts again at 3', () => {
    const g = local(); g.until('play');
    const text = shown(g.app);
    g.pause(); g.resume(); g.w.tick(90);
    expect(shown(g.app)).toBe('1');
    g.pause();
    expect(g.s.match.phase).toBe('paused'); expect(g.s.pausedFrom).toBe('play'); expect(shown(g.app)).toBe(text);
    g.w.tick(200); g.resume();
    const frame = g.s.match.frame;
    g.w.tick(); expect(shown(g.app)).toBe('3');
    g.w.tick(HOLD - 1); expect(g.s.match.frame).toBe(frame);
  });
  it('gives the texts of the court back as they were', () => {
    const g = local(); g.until('serve');
    const zoom = g.s.hud.zoomFx, pending = { text: 'M', color: '#fff', in: 9, end: 9 };
    g.s.hud.pendingZoom = pending; g.s.hud.reasonTimer = 40;
    const t = zoom!.t;
    g.pause(); g.resume(); g.w.tick(HOLD / 2);
    expect(shown(g.app)).toBe('2'); expect(g.s.hud.reasonTimer).toBe(40);
    g.pause();
    expect(g.s.hud.zoomFx).toBe(zoom); expect(g.s.hud.zoomFx!.t).toBe(t); expect(g.s.hud.pendingZoom).toBe(pending);
  });
  it('a pause in the countdown of the match start goes on with that countdown, not with a second one', () => {
    const g = local(); g.w.tick(70);
    expect(g.s.match.phase).toBe('countdown'); expect(shown(g.app)).toBe('2');
    const frame = g.s.match.frame;
    g.pause(); g.resume(); g.w.tick();
    expect(g.s.match.frame).toBe(frame + 1); expect(shown(g.app)).toBe('2'); expect(g.w.sounds).toEqual([2]);
  });
  it('a pause over the result has none', () => {
    const g = local(); g.s.match.phase = 'over'; g.s.match.autoRestart = 500;
    g.pause(); g.resume();
    const left = g.s.match.autoRestart; g.w.tick();
    expect(g.s.match.autoRestart).toBe(left - 1);
  });
  it('a pause between two points has one', () => {
    const g = local(); g.until('point'); g.pause(); g.resume();
    const timer = g.s.match.timer; g.w.tick(HOLD);
    expect(g.s.match.timer).toBe(timer);
  });
  it('with reduced motion the number stands at its full size', () => {
    const g = local('bot', true); g.until('play'); g.pause(); g.resume();
    const sizes = new Set<number>();
    for (let i = 0; i < HOLD - 1; i++) { g.w.tick(); sizes.add(g.s.hud.zoomFx!.t); }
    expect(sizes.size).toBe(1); expect([...sizes][0]).toBeGreaterThanOrEqual(30); expect([...sizes][0]).toBeLessThan(84);
  });
  it('leaving during it leaves nothing for the next match', () => {
    const g = local(); g.until('play'); g.pause(); g.resume(); g.w.tick(10);
    toMainMenu(g.app, g.deps); newGame(g.app, g.deps);
    const frame = g.s.match.frame; g.w.tick();
    expect(g.s.match.frame).toBe(frame + 1); expect(shown(g.app)).toBe('3');
  });
});

const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const FRAME_MS = 1000 / 60;
const KIT: OnlineKit = { createLockstep, createRunner, createPauseControl, switchChannel };
/** A side that resumes at once, as v0.37.0 does. */
const OLD: OnlineKit = { ...KIT, createPauseControl: d => createPauseControl({ ...d, countsDown: () => false }) };
afterEach(() => { installOnlineKit(KIT); });

function duel(kits: [OnlineKit, OnlineKit] = [KIT, KIT], latency = 3) {
  const clock = { ms: 0 };
  let link = fakeLink({ seed: 3, minLatency: latency, maxLatency: latency });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) });
    installOnlineKit(kits[side]);
    onlineMatch(app).start({ result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms });
    return { app, w: world(app) };
  });
  const ticks = (i: Side): number => peers[i].app.session.online.runner!.ticks;
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { clock.ms += FRAME_MS; link.advance(); for (const p of peers) p.w.tick(); } };
  const point = (): void => { for (const p of peers) p.app.session.match.score = [1, 0]; };
  const pause = (i: Side): void => onlineMatch(peers[i].app).pause('menu');
  const resume = (i: Side): void => onlineMatch(peers[i].app).resume();
  /** Steps until both runners move again; the step each one moved at. */
  const restart = (max = 400): [number, number] => {
    const from = [ticks(0), ticks(1)], at: [number, number] = [-1, -1];
    for (let n = 1; n <= max && at.includes(-1); n++) { step(); for (const i of [0, 1] as const) if (at[i] < 0 && ticks(i) > from[i]) at[i] = n; }
    return at;
  };
  const relink = (fresh: FakeLink): void => { link = fresh; for (const i of [0, 1] as const) onlineMatch(peers[i].app).linkRestored(fresh.ends[i]); };
  const used = (i: Side): number => peers[0].app.session.online.control!.accounts[i].used;
  step(260); point(); step(10);   // past the countdown of the start
  return { peers, clock, step, pause, resume, restart, relink, ticks, used };
}
const agree = (d: ReturnType<typeof duel>): void => {
  const [a, b] = d.peers.map(p => p.app.session.online);
  const at = Math.floor(Math.min(d.ticks(0), d.ticks(1), a.runner!.confirmedTicks, b.runner!.confirmedTicks) / 30) * 30 - 1;
  expect(a.checkpoints.get(at)).toBeDefined(); expect(a.checkpoints.get(at)).toBe(b.checkpoints.get(at));
  expect([a.phase, b.phase]).toEqual(['playing', 'playing']);
};

describe('3, 2, 1 after an online pause (#2966)', () => {
  it.each([[0, 3], [1, 3], [0, 9], [1, 9]] as const)('side %i resumes (latency %i ticks): both see it and go on in the same moment', (side, latency) => {
    const d = duel([KIT, KIT], latency);
    d.pause(side); d.step(60);
    d.resume(side);
    const seen = [new Set<string>(), new Set<string>()], from = [d.ticks(0), d.ticks(1)], at = [-1, -1];
    for (let n = 1; n < 400 && at.includes(-1); n++) {
      d.step();
      d.peers.forEach((p, i) => { if (at[i] < 0 && d.ticks(i as Side) > from[i]) at[i] = n; else if (at[i] < 0 && shown(p.app)) seen[i].add(shown(p.app)!); });
    }
    expect(seen.map(s => [...s])).toEqual([['3', '2', '1'], ['3', '2', '1']]);
    expect(Math.abs(at[0] - at[1])).toBeLessThanOrEqual(1);
    expect(Math.max(...at)).toBeLessThanOrEqual(HOLD + 2 * latency + 2); expect(Math.min(...at)).toBeGreaterThanOrEqual(HOLD);
    d.step(300); agree(d);
  });
  it('counts as pause time of the player who resumed', () => {
    const d = duel(); d.pause(1); d.step(60); d.resume(1); d.restart();
    expect(d.used(0)).toBe(0);
    expect(d.used(1)).toBeGreaterThan(2900); expect(d.used(1)).toBeLessThan(3100);
  });
  it('if both paused, it starts after the second Resume and counts for that player', () => {
    const d = duel(); d.pause(0); d.pause(1); d.step(60);
    d.resume(0); d.step(60);
    expect(d.peers.map(p => shown(p.app))).toEqual([null, null]);
    d.resume(1); d.restart();
    expect(d.used(0)).toBeLessThan(1200); expect(d.used(1)).toBeGreaterThan(3900);
  });
  it('a pause of the other player ends it, and only the time shown counts', () => {
    const d = duel(); d.pause(0); d.step(60); d.resume(0); d.step(60);
    d.pause(1); d.step(20);
    expect(d.peers.map(p => shown(p.app))).toEqual([null, null]);
    expect(d.used(0)).toBeGreaterThan(1900); expect(d.used(0)).toBeLessThan(2200);
    d.resume(1); d.step(10); expect(d.peers.map(p => shown(p.app))).toEqual(['3', '3']);
  });
  it.each([0, 1] as const)('side %i opens and closes the pause again and again: the match never stands longer than the allowance', side => {
    const d = duel();
    let stood = 0;
    for (let n = 0; n < 60; n++) {
      const from = d.ticks(0), at = d.clock.ms;
      d.pause(side); d.step(8); d.resume(side); d.restart();
      stood += d.clock.ms - at - (d.ticks(0) - from) * FRAME_MS;
    }
    // Each pause itself lasts 8 steps plus the way to the other side and stays countable. The countdowns stop with the allowance: 60 of them would be 120 s.
    const pauses = 60 * 8 * FRAME_MS, ways = 60 * 8 * FRAME_MS;
    expect(d.used(side)).toBeLessThan(PAUSE_BUDGET_MS + pauses);
    expect(stood).toBeLessThan(PAUSE_BUDGET_MS + pauses + ways);
    agree(d);
  });
  it('counts the same time on both sides when the guest breaks off its own countdown again and again on a slow link', () => {
    const d = duel([KIT, KIT], 9);
    d.pause(1); d.step(8);
    for (let n = 0; n < 40; n++) { d.resume(1); d.step(40); d.pause(1); d.step(20); }
    // The guest checks the end of its allowance against its own measure: without the same count it refuses for seconds.
    for (let n = 0; n < 1800 && !d.peers[0].app.session.online.canEndPause; n++) d.step();
    onlineMatch(d.peers[0].app).endPause(); d.step(60);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  });
  it.each([0, 1] as const)('a link lost during the countdown of side %i takes the number away, and the match goes on when it is back', side => {
    const d = duel(); d.pause(side); d.step(30); d.resume(side); d.step(50);
    expect(d.peers.map(p => shown(p.app) !== null)).toEqual([true, true]);
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    const used = d.used(side), at = [d.ticks(0), d.ticks(1)];
    d.step(200);
    expect(d.peers.map(p => shown(p.app))).toEqual([null, null]);
    expect([d.ticks(0), d.ticks(1)]).toEqual(at);
    expect(d.used(side)).toBe(used); expect(used).toBeLessThan(1700);   // only the time it ran, and none without a link
    d.relink(fakeLink({ seed: 4, minLatency: 3, maxLatency: 3 }));
    expect(Math.max(...d.restart())).toBeLessThan(40);
    d.step(300); agree(d);
  });
  it.each([0, 1] as const)('side %i leaves during the countdown: the match ends on both sides and no number stays', side => {
    const d = duel(), other = (1 - side) as Side;
    d.pause(side); d.step(30); d.resume(side); d.step(50);
    expect(d.peers.map(p => shown(p.app) !== null)).toEqual([true, true]);
    const at = d.ticks(other);
    onlineMatch(d.peers[side].app).leave(); d.step(150);
    expect(d.peers.map(p => p.app.session.online.phase)).not.toContain('playing');
    expect(d.peers[other].app.session.online.endReason).toBe('left');
    expect(d.peers.map(p => [p.app.session.resume, /^[123]$/.test(p.app.session.hud.zoomFx?.text ?? '')])).toEqual([[null, false], [null, false]]);
    expect(d.ticks(other)).toBeLessThanOrEqual(at + 1);   // the end itself lets one tick through, also out of a plain pause
  });
  it('goes on at once when less than two seconds of the allowance are left', () => {
    const d = duel(); d.pause(1); d.step(29 * 60); d.resume(1);
    expect(Math.max(...d.restart())).toBeLessThan(20);
    expect(d.peers.map(p => shown(p.app))).toEqual([null, null]);
  });
  it('an allowance used by countdowns can be ended by the other player, on both sides', () => {
    const d = duel();
    for (let n = 0; n < 12; n++) { d.pause(1); d.step(8); d.resume(1); d.restart(); }
    d.pause(1); d.step(6 * 60);
    expect(d.peers[0].app.session.online.canEndPause).toBe(true);
    onlineMatch(d.peers[0].app).endPause(); d.step(30);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['forfeit', 'forfeit']);
  });
  it.each([0, 1] as const)('a pause of side %i that ended without a link has none: the match goes on as soon as the link is back', side => {
    const d = duel(); d.pause(side); d.step(60);
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    d.resume(side); d.step(30);
    const fresh = fakeLink({ seed: 4, minLatency: 3, maxLatency: 3 });
    d.relink(fresh);
    expect(Math.max(...d.restart())).toBeLessThan(40);
    expect(d.peers.map(p => shown(p.app))).toEqual([null, null]);
    d.step(300); agree(d);
    // The next pause has its countdown again.
    d.pause(side); d.step(30); d.resume(side);
    expect(Math.min(...d.restart())).toBeGreaterThanOrEqual(HOLD);
  });
  it.each([[OLD, KIT], [KIT, OLD]] as [OnlineKit, OnlineKit][])('plays on with a side that resumes at once (%#)', (host, guest) => {
    const d = duel([host, guest]);
    for (const side of [0, 1] as const) {
      d.pause(side); d.step(60); d.resume(side);
      expect(Math.max(...d.restart())).toBeLessThanOrEqual(HOLD + 10);
      d.step(300); agree(d);
    }
  });
});
