import { beforeAll, describe, expect, it } from 'vitest';
import { W } from '../../../src/config/constants';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { TEAM_W } from '../../../src/config/tower';
import { PAUSE_BUDGET_MS } from '../../../src/config/net';
import { CUSTOM_DEFAULT, type TeamRules } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { onlineMatchLog, replayFromOnlineLog } from '../../../src/game/online-log';
import { onlineMatch, quitDeparture } from '../../../src/game/online-match';
import { offRecord } from '../../../src/game/match-counts';
import { isPlaytest } from '../../../src/game/playtest';
import { deviceLost, gameOver, nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { pointerBlobX, teamMatch } from '../../../src/game/team-match';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { replayMatch } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import type { InputFrame, MatchStats, Side } from '../../../src/sim/types';
import { decodeReplay } from '../../../src/storage/replay-codec';
import type { PlaceFrames } from '../../../src/sim/replay';
import { fakeLink, type FakeLink } from '../net/fake-channel';

beforeAll(() => { installMoves(MOVES); installTeam(TEAM); });

type Seats = [0 | 1 | 2 | 3, 0 | 1 | 2 | 3];
const LINE_UPS: [string, Seats][] = [['on one side', [0, 2]], ['on the right side', [3, 1]], ['on opposite sides', [0, 1]], ['at the net, opposite', [3, 2]]];
const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const cos = (name: string, color: string, ball: Cosmetics['ball'] = 'ball:logo'): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball, country: 'XX', level: null });
const result = (seats: Seats): HandshakeResult => ({
  rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD,
    team: { v: 1, bots: [0, 1, 2, 3].map(p => !(seats as number[]).includes(p)) as unknown as TeamRules['bots'], online: { seats, level: 0 } } },
  seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Orange')],
});

interface Peer { app: AppState; deps: TickDeps; recorded: number[]; play: boolean }
const script = (side: number) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45, jump = (t + side * 9) % 70 === 0;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump, jumpPressed: jump, ...((t + side) % 200 > 180 ? { crouch: true as const } : {}) };
};
function peer(side: Side, link: FakeLink, hs: HandshakeResult, clock: { ms: number }, frames = script(side)): Peer {
  const app = createAppState({ createFxState, rng: seededRng(side + 1) }), recorded: number[] = [];
  let tick = 0;
  const none = () => {};
  const sinks = {
    hud: app.session.hud, faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: (w: Side) => deviceLost(app, w),
    blobColor: (i: number) => app.session.match.blobs[i]!.color, nameOf: (i: number) => nameOf(app, i),
    onGameOver: (w: Side) => gameOver(app, w, app.session.match.stats as MatchStats, { burstConfetti: none, buzz: none, tourRecord: none, saveStreak: none, recordProfileGame: w2 => { recorded.push(w2); } }),
    hitSound: none, wallSound: none, netSound: none, jumpSound: none, landSound: none, sandSound: none, pointSound: none, matchEndSound: none, countdownSound: none, serveSound: none,
    spikeSound: none, diveSound: none, crouchSound: none, buzz: none, spawnParticles: none, sandSpray: none, landNear: none, onNextSet: none, onMatchRestarted: none, onTournamentDue: none,
  } as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(99), controls: () => [frames(tick++), IDLE], updateDecor: none, sinks };
  onlineMatch(app).start({ result: hs, side, channel: link.ends[side], build: 'b', now: () => clock.ms });
  return { app, deps, recorded, play: true };
}
function pair(seats: Seats, frames?: (t: number) => InputFrame) {
  const link = fakeLink({ seed: 11 }), clock = { ms: 0 }, hs = result(seats);
  const peers: [Peer, Peer] = [peer(0, link, hs, clock, frames), peer(1, link, hs, clock, frames)];
  const run = (until: () => boolean, cap = 60_000) => { for (let i = 0; i < cap && !until(); i++) { clock.ms += 1000 / 60; link.advance(); for (const p of peers) if (p.play) tickGame(p.app, p.deps); } };
  return { peers, run, clock, link };
}
const online = (p: Peer) => p.app.session.online;
const scored = (p: Peer) => p.app.session.match.score.some(n => n > 0);

describe.each(LINE_UPS)('an online match of two against two, people %s (#3000)', (_, seats) => {
  it('is one match on both devices, to its end, and its replay plays the same', () => {
    const { peers, run } = pair(seats);
    run(() => peers.every(p => online(p).runner!.confirmedTicks >= 400));
    for (const p of peers) expect(p.app.session.match.blobs).toHaveLength(4);
    run(() => peers.every(p => online(p).phase === 'ended'));
    expect(peers.map(p => online(p).endReason)).toEqual(['over', 'over']);
    expect(checksumMatch(peers[0].app.session.match)).toBe(checksumMatch(peers[1].app.session.match));
    expect(peers.map(p => p.recorded), 'nothing is paid or counted').toEqual([[], []]);
    for (const [seat, p] of peers.entries()) {
      const log = onlineMatchLog(p.app)!;
      expect(checksumMatch(replayMatch(log))).toBe(log.end.checksum);
      const doc = replayFromOnlineLog(log)!;
      expect(doc).toMatchObject({ version: 2, ownSide: seats[seat]! & 1, rules: { level: 0, team: { v: 1 } } });
      expect(checksumMatch(replayMatch(decodeReplay<PlaceFrames>(doc)))).toBe(log.end.checksum);
    }
  });

  it('each person moves the wobble at the own place, on both devices', () => {
    const { peers, run } = pair(seats, () => ({ ...IDLE, jump: true, jumpPressed: true }));
    const jumped = new Set<number>();
    run(() => { peers[0].app.session.match.blobs.forEach((b, i) => { if (b.y < 480 && peers[0].app.session.match.phase === 'serve') jumped.add(i); }); return online(peers[0]).runner!.confirmedTicks >= 260; });
    for (const seat of seats) expect([...jumped], `place ${seat}`).toContain(seat);
  });

  it('shows four players: the names of both people with their colours, bots elsewhere', () => {
    const { peers } = pair(seats), [a, b] = peers.map(p => teamMatch(p.app.session)?.looks);
    expect(a).toEqual(b);
    expect(seats.map(p => a?.[p]?.name)).toEqual(['Hanna', 'Gus']);
    expect(new Set(a?.map(l => l.color)).size).toBe(4);
    for (const p of peers) { expect(isPlaytest(p.app.session)).toBe(false); expect(offRecord(p.app.session)).toBe(true); }
  });

  it('serves with the ball of the person on that side, of the host for two people, and of the other side for bots alone', () => {
    const hs = result(seats), clock = { ms: 0 }, link = fakeLink({ seed: 11 });
    hs.cosmetics = [cos('Hanna', 'Orange', 'ball:earth'), cos('Gus', 'Orange', 'ball:swirl')];
    const [host, guest] = seats.map(p => p & 1), want = [0, 1].map(side => (side === guest && host !== guest ? 'ball:swirl' : 'ball:earth'));
    for (const side of [0, 1] as const) expect(peer(side, link, hs, clock).app.session.ballBySide).toEqual(want);
  });

  it('knows on which side the player of this device is', () => {
    const { peers } = pair(seats);
    peers.forEach((p, seat) => { for (const w of [0, 1] as const) expect(deviceLost(p.app, w)).toBe((seats[seat]! & 1) !== w); });
  });

  it('a pointer steers the own wobble: its place comes from the wide court, and its target goes back to it', () => {
    const { peers, run } = pair(seats, () => ({ ...IDLE, dragX: 120 }));
    peers.forEach((p, seat) => { expect(pointerBlobX(p.app.session, 0)).toBeCloseTo(p.app.session.match.blobs[seats[seat]!]!.x * W / TEAM_W); });
    run(() => peers.every(p => online(p).runner!.confirmedTicks >= 20));
    for (const [seat, p] of peers.entries()) expect(online(p).lockstep!.framesThrough(10)[9]![seat]!.dragX).toBe(Math.round(120 * TEAM_W / W));
  });

  const noWinner = (peers: readonly Peer[]) => {
    for (const p of peers) {
      expect(online(p)).toMatchObject({ phase: 'ended', departureEnd: null, forfeitWinner: null });
      expect(online(p).afkEnd?.kind).not.toBe('scored');
      expect(p.recorded).toEqual([]);
    }
  };
  const midMatch = () => { const s = pair(seats); s.run(() => s.peers.every(scored)); expect(s.peers.every(scored)).toBe(true); return s; };

  it.each([0, 1])('ends without a winner when seat %i leaves', seat => {
    const { peers, run } = midMatch(), stays = peers[1 - seat]!, goes = peers[seat]!;
    expect(quitDeparture(goes.app.session)).toBeNull();
    onlineMatch(goes.app).leave(); goes.play = false;
    run(() => online(stays).phase === 'ended', 200);
    expect(online(stays).endReason).toBe('left'); noWinner([stays]);
    expect(onlineMatch(stays.app).tick(stays.deps)).toEqual([]);
  });

  it.each([0, 1])('ends without a winner when seat %i gives up', seat => {
    const { peers, run } = midMatch();
    expect(onlineMatch(peers[seat]!.app).giveUp()).toBe(true);
    const events = onlineMatch(peers[seat]!.app).tick(peers[seat]!.deps);
    run(() => peers.every(p => online(p).phase === 'ended'), 200);
    expect(peers.map(p => online(p).endReason)).toEqual(seat === 0 ? ['gaveUp', 'peerGaveUp'] : ['peerGaveUp', 'gaveUp']);
    expect(events).toEqual([]); noWinner(peers);
  });

  it.each([0, 1])('ends without a winner when seat %i is away too long', seat => {
    const s = pair(seats), { peers, run } = s;
    run(() => peers.every(scored));
    const deps = peers[seat]!.deps; peers[seat]!.deps = { ...deps, controls: () => [IDLE, IDLE] };
    run(() => peers.every(p => online(p).phase === 'ended'), 60 * 60);
    expect(peers.map(p => online(p).endReason)).toEqual(['afk', 'afk']); noWinner(peers);
  });

  it.each([0, 1])('ends without a winner when seat %i uses up the pause', seat => {
    const { peers, run, clock } = midMatch(), from = clock.ms;
    onlineMatch(peers[seat]!.app).pause('menu');
    run(() => { onlineMatch(peers[1 - seat]!.app).endPause(); return peers.every(p => online(p).phase === 'ended'); }, 60 * 90);
    expect(clock.ms - from).toBeGreaterThanOrEqual(PAUSE_BUDGET_MS);
    noWinner(peers);
  });
});
