import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { gameOver, giveUp, newGame, onMatchRestarted, pauseGame, resumeGame, showTournament, startAttract, tickGame, toMainMenu, type MatchTicketEnd, type SessionDeps, matchSeasons } from '../../../src/game/session';
import { onlineMatch } from '../../../src/game/online-match';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { isMatchRunning } from '../../../src/sim/phase-class';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { fakeLink } from '../net/fake-channel';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { adoptOpenMatch, rebuildMatch, REBUILD_CHUNK, snapshotOpenMatch, type OpenMatchSnapshot } from '../../../src/game/open-match';
import { checksumMatch } from '../../../src/sim/checksum';
import { quantDrag } from '../../../src/sim/input-grid';
import { mathRng, seededRng } from '../../../src/sim/rng';
import type { ReplayDoc } from '../../../src/storage/replay-codec';

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};
const turn = async () => undefined;
const GRANT = { id: 'ticket-1', seed: 424242, initialFrame: 5, weekendFactor: 1 };

/** One local bot match with every outside effect recorded. `custom.points` keeps the match short. */
function rig(opts: { points?: number; sets?: 1 | 3 } = {}) {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = 'bot'; s.turbo = false; s.level = 1; s.setsMode = opts.sets ?? 1;
  s.custom.on = true; s.custom.points = opts.points ?? 5; s.custom.deuce = false; s.custom.sets = opts.sets ?? 1;
  const docs: ReplayDoc[] = [], ends: MatchTicketEnd[] = [], writes: OpenMatchSnapshot[] = [];
  let cleared = 0, settled = 0, given = 0, menus: string[] = [];
  const deps: SessionDeps = {
    rng, profileOf: () => null, ticket: GRANT,
    burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: () => { settled++; }, recordGiveUp: () => { given++; }, saveStreak: noop,
    openMenu: kind => { menus.push(kind); }, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: 'replay-1', createdAt: 1, build: 'test' }), save: doc => { docs.push(doc); } },
    ticketEnded: end => { ends.push(end); },
    openMatch: { write: w => { writes.push(w); }, clear: () => { cleared++; } },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => gameOver(app, winner, s.match.stats, deps), onNextSet: noop,
    onMatchRestarted: () => onMatchRestarted(app, deps), onTournamentDue: noop };
  // The scripted human follows the ball, so rallies, points and set breaks happen; it reads only the sim state.
  const controls = () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y > 300 }, idle] as const;
  const tick = (n = 1) => { for (let i = 0; i < n && s.match.phase !== 'over'; i++) tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks, openMatch: deps.openMatch }); };
  const toEnd = () => { for (let i = 0; i < 200_000 && s.match.phase !== 'over'; i++) tick(); };
  return { app, deps, docs, ends, writes, tick, toEnd, counts: () => ({ cleared, settled, given, menus }) };
}

/** The match in `from` is stored, then rebuilt into a new app, which plays on. */
async function continued(from: ReturnType<typeof rig>, ...more: Parameters<typeof rig>) {
  const last = from.writes[from.writes.length - 1]!;
  const to = rig(...more);
  const rebuilt = await rebuildMatch(last.replay, turn);
  expect(rebuilt).not.toBeNull();
  adoptOpenMatch(to.app, { profileOf: () => null, records: true, openMenu: kind => { to.counts().menus.push(kind); } }, last.replay, rebuilt!, last.variant,
    { daytime: last.daytime, weekendFactor: last.weekendFactor, bot: last.bot, ticketId: last.ticketId });
  return { to, rebuilt: rebuilt!, last };
}

describe('an open bot match (#2407)', () => {
  it('starts a match with a snapshot at once, a stored match of zero ticks', () => {
    const a = rig();
    expect(newGame(a.app, a.deps)).toBe(true);
    expect(a.writes).toHaveLength(1);
    expect(a.writes[0]!.replay.length).toBe(0);
    expect(a.writes[0]!.ticketId).toBe('ticket-1');
    expect(a.writes[0]!.replay.rules.mode).toBe('bot');
  });

  it('reaches the same state, replay and ticket log as a match without a break', async () => {
    for (const cut of [1, 80, 450, 1500, 3000]) {
      const whole = rig();
      newGame(whole.app, whole.deps); whole.toEnd();
      const broken = rig();
      newGame(broken.app, broken.deps); broken.tick(cut);
      if (broken.app.session.match.phase === 'over') continue;
      pauseGame(broken.app, broken.deps);
      const { to } = await continued(broken);
      const s = to.app.session;
      expect(s.match.phase).toBe('paused');
      expect(to.counts().menus).toEqual(['pause']);
      // the pause itself is no tick: the stored state is the state at the cut
      expect(checksumMatch({ ...s.match, phase: s.pausedFrom! })).toBe(checksumMatch({ ...broken.app.session.match, phase: broken.app.session.pausedFrom! }));
      resumeGame(to.app, to.deps); to.toEnd();
      expect(checksumMatch(to.app.session.match)).toBe(checksumMatch(whole.app.session.match));
      expect(to.app.session.match.score).toEqual(whole.app.session.match.score);
      expect(to.docs).toHaveLength(1);
      expect(to.docs[0]).toEqual(whole.docs[0]);
      expect(to.ends).toEqual(whole.ends);
      expect(to.counts().settled).toBe(1);
    }
  });

  it('continues a match with several sets across a set break', async () => {
    const whole = rig({ points: 5, sets: 3 });
    newGame(whole.app, whole.deps); whole.toEnd();
    const broken = rig({ points: 5, sets: 3 });
    newGame(broken.app, broken.deps);
    let cut = 0;
    while (broken.app.session.match.phase !== 'setend' && broken.app.session.match.phase !== 'over' && cut++ < 100_000) broken.tick();
    expect(broken.app.session.match.phase).toBe('setend');
    pauseGame(broken.app, broken.deps);
    const { to } = await continued(broken, { points: 5, sets: 3 });
    expect(to.app.session.pausedFrom).toBe('setend');
    resumeGame(to.app, to.deps); to.toEnd();
    expect(checksumMatch(to.app.session.match)).toBe(checksumMatch(whole.app.session.match));
    expect(to.docs[0]).toEqual(whole.docs[0]);
  });

  it('plays by the stored rules, not by the settings of the reloaded page', async () => {
    const a = rig({ points: 5 });
    newGame(a.app, a.deps); a.tick(200); pauseGame(a.app, a.deps);
    const { to, last } = await continued(a, { points: 10, sets: 3 });
    expect(to.app.session.custom.points).toBe(10);
    expect(to.app.session.resumedRules?.custom.points).toBe(5);
    expect(snapshotOpenMatch(to.app)!.replay.rules).toEqual(last.replay.rules);
    resumeGame(to.app, to.deps); to.toEnd();
    expect(to.docs[0]!.rules.custom.points).toBe(5);
    // the next match plays by the live settings again
    newGame(to.app, to.deps);
    expect(to.app.session.resumedRules).toBeNull();
    expect(to.writes[to.writes.length - 1]!.replay.rules.custom.points).toBe(10);
  });

  it('keeps the match at a point end and at a pause, and clears it at the end, a give-up or a leave', () => {
    const a = rig();
    newGame(a.app, a.deps);
    const afterStart = a.writes.length;
    let guard = 0;
    while (a.app.session.match.score[0] + a.app.session.match.score[1] === 0 && guard++ < 100_000) a.tick();
    expect(a.writes.length).toBeGreaterThan(afterStart);
    const atPoint = a.writes.length;
    a.tick(3); pauseGame(a.app, a.deps);
    expect(a.writes.length).toBe(atPoint + 1);
    expect(a.counts().cleared).toBe(0);
    giveUp(a.app, { ...a.deps }, 0);
    expect(a.counts().cleared).toBe(1);
    expect(a.counts().given).toBe(1);

    const b = rig();
    newGame(b.app, b.deps); b.tick(100);
    const before = b.writes.length;
    toMainMenu(b.app, { rng: b.deps.rng, openMenu: noop, openMatch: b.deps.openMatch });
    expect(b.writes.length).toBe(before);   // leaving abandons the match as before: nothing is kept
    expect(b.counts().cleared).toBe(1);
    expect(b.app.session.resumedRules).toBeNull();

    const c = rig();
    newGame(c.app, c.deps); c.toEnd();
    expect(c.counts().cleared).toBe(1);
    expect(c.docs).toHaveLength(1);
    // a finished match writes no more
    const n = c.writes.length;
    toMainMenu(c.app, { rng: c.deps.rng, openMenu: noop, openMatch: c.deps.openMatch });
    expect(c.writes.length).toBe(n);
  });

  /** Plays on past the first point, where a bot match is kept, then pauses, where a bot match is kept again (#2736). */
  const pastPointAndPause = (r: ReturnType<typeof rig>, step = () => r.tick()) => {
    const m = r.app.session.match;
    for (let i = 0; i < 100_000 && m.score[0] + m.score[1] === 0; i++) step();
    expect(m.score[0] + m.score[1], 'a point was played').toBeGreaterThan(0);
    expect(isMatchRunning(m.phase), 'the match still runs').toBe(true);
    expect(snapshotOpenMatch(r.app)).toBeNull();
    pauseGame(r.app, r.deps);
    return r.writes;
  };

  it('keeps a bot match at its start, a point and a pause: the counter-check for the modes below (#2736)', () => {
    const a = rig();
    newGame(a.app, a.deps);
    const m = a.app.session.match;
    for (let i = 0; i < 100_000 && m.score[0] + m.score[1] === 0; i++) a.tick();
    pauseGame(a.app, a.deps);
    expect(a.writes.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps nothing for two players on one device', () => {
    const a = rig();
    a.app.session.mode = '2p'; a.app.session.devs = ['wasd', 'arrows'];
    expect(newGame(a.app, a.deps)).toBe(true);
    expect(pastPointAndPause(a)).toHaveLength(0);
  });

  it('keeps nothing for a tournament match (#2736)', () => {
    const a = rig(), s = a.app.session;
    s.mode = 'tournament';
    s.tour = newTournament('single');
    for (const [name, device] of [['Ann', 'wasd'], ['Ben', 'arrows']] as const) s.tour.players.push({ name, color: 'Orange', device, profileId: null, stats: newPlayerStats() });
    startRun(s.tour, seededRng(2), s.custom);
    expect(nextMatch(s.tour)).not.toBeNull();
    showTournament(a.app, { rng: a.deps.rng, showTournamentUi: noop });
    expect(newGame(a.app, a.deps)).toBe(true);
    expect(s.mode).toBe('tournament');
    expect(pastPointAndPause(a)).toHaveLength(0);
  });

  it('keeps nothing for an online match (#2736)', () => {
    const peers = [rig(), rig()] as const, link = fakeLink({ seed: 7 }), clock = { ms: 0 };
    const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
    const result: HandshakeResult = { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...peers[0].app.session.custom } }, seed: 4242, daytime: 'noon', seasons: [],
      maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
    for (const side of [0, 1] as const) onlineMatch(peers[side].app).start({ result, side, channel: link.ends[side], build: 'b', now: () => clock.ms });
    expect(peers[0].app.session.mode).toBe('online');
    const step = () => { clock.ms += 1000 / 60; link.advance(); for (const p of peers) p.tick(); };
    expect(pastPointAndPause(peers[0], step)).toHaveLength(0);
    expect(peers[0].counts().menus, 'the online pause opened its screen').toContain('pause');
    expect(peers[1].writes).toHaveLength(0);
  });

  it('keeps nothing for the attract match, a bots match behind the onboarding (#2736)', () => {
    const a = rig(), s = a.app.session;
    startAttract(a.app, a.deps);
    expect(s.attract).not.toBeNull();
    expect(s.mode).toBe('bots');
    expect(pastPointAndPause(a)).toHaveLength(0);
  });

  it('refuses a stored match that does not rebuild to its stored state', async () => {
    const a = rig();
    newGame(a.app, a.deps); a.tick(300); pauseGame(a.app, a.deps);
    const doc = a.writes[a.writes.length - 1]!.replay;
    expect(await rebuildMatch({ ...doc, finalChecksum: (doc.finalChecksum + 1) >>> 0 }, turn)).toBeNull();
    expect(await rebuildMatch({ ...doc, body: 'garbage' }, turn)).toBeNull();
    expect(await rebuildMatch(doc, turn)).not.toBeNull();
  });

  it('plays in chunks and hands the event loop back after each one', async () => {
    const a = rig({ points: 25, sets: 3 });
    newGame(a.app, a.deps); a.tick(2 * REBUILD_CHUNK + 500); pauseGame(a.app, a.deps);
    const doc = a.writes[a.writes.length - 1]!.replay, reported: number[] = [];
    expect(doc.length).toBeGreaterThan(2 * REBUILD_CHUNK);
    let turns = 0;
    expect(await rebuildMatch(doc, async () => { turns++; }, played => { reported.push(played); })).not.toBeNull();
    // a turn after every chunk that does not reach the end of the log, with the progress at each of them
    expect(turns).toBe(Math.ceil(doc.length / REBUILD_CHUNK) - 1);
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(reported).toEqual(Array.from({ length: turns }, (_, i) => (i + 1) * REBUILD_CHUNK));
  });

  it('continues in the same arena and light, also in the sets after the break (arenas)', async () => {
    const setup = () => { const r = rig({ points: 5, sets: 3 }); r.app.session.custom.arena = 4; r.app.session.custom.daytime = 0; return r; };
    const whole = setup();
    newGame(whole.app, whole.deps); whole.toEnd();
    const broken = setup();
    newGame(broken.app, broken.deps);
    for (let i = 0; i < 100_000 && broken.app.session.match.phase !== 'setend'; i++) broken.tick();
    expect(broken.app.session.match.phase).toBe('setend');
    pauseGame(broken.app, broken.deps);
    const { to } = await continued(broken, { points: 5, sets: 3 });
    const a = broken.app.session, b = to.app.session;
    expect(a.arena).toBe('snow');
    expect(b.arena).toBe(a.arena);
    expect(b.daytime).toBe(a.daytime);
    expect(b.setDaytimes).toEqual(a.setDaytimes);
    expect(b.setDaytimes.length).toBeGreaterThan(1);
    resumeGame(to.app, to.deps); to.toEnd();
    expect(b.arena).toBe('snow');
    expect(b.daytime).toBe(whole.app.session.daytime);   // the light of the last set is the one of an unbroken match
    expect(to.docs[0]).toEqual(whole.docs[0]);
  });

  it('goes on in the seasons it started in, until the next match (#2950)', async () => {
    const a = rig();
    newGame(a.app, { ...a.deps, seasons: () => ['weekFairy'] }); a.tick(300); pauseGame(a.app, a.deps);
    const last = a.writes[a.writes.length - 1]!, rebuilt = await rebuildMatch(last.replay, turn), to = rig();
    const adopt = (doc: typeof last.replay) => adoptOpenMatch(to.app, { profileOf: () => null, records: true, openMenu: noop }, doc, rebuilt!, null, { daytime: 'dusk', weekendFactor: 1, bot: last.bot, ticketId: null });
    adopt(last.replay);
    expect(matchSeasons(to.app.session)).toEqual(['weekFairy']);
    expect(to.app.session.replayRecorder!.snapshot(to.app.session.match, 'play').scenery!.seasons).toEqual(['weekFairy']);
    newGame(to.app, to.deps);
    expect(matchSeasons(to.app.session)).toBeUndefined();
    adopt({ ...last.replay, scenery: undefined });   // from before the scenery was stored: its replay shows none either
    expect(matchSeasons(to.app.session)).toEqual([]);
    toMainMenu(to.app, to.deps);
    expect(matchSeasons(to.app.session)).toBeUndefined();
  });

  it('still loads a stored match from before arenas: no arena, the stored light (arenas)', async () => {
    const a = rig();
    newGame(a.app, a.deps); a.tick(300); pauseGame(a.app, a.deps);
    const last = a.writes[a.writes.length - 1]!;
    const { arena: _a, daytime: _d, ...oldCustom } = last.replay.rules.custom as Record<string, unknown>;
    const { arena: _x, ...oldScenery } = last.replay.scenery!;
    const old = { ...last.replay, rules: { ...last.replay.rules, custom: oldCustom as never }, scenery: { ...oldScenery, later: undefined } };
    const rebuilt = await rebuildMatch(old, turn);
    expect(rebuilt).not.toBeNull();
    const to = rig();
    adoptOpenMatch(to.app, { profileOf: () => null, records: true, openMenu: noop }, old, rebuilt!, null, { daytime: 'dusk', weekendFactor: 1, bot: last.bot, ticketId: null });
    expect(to.app.session.arena).toBeUndefined();
    expect(to.app.session.daytime).toBe('dusk');
    expect(to.app.session.setDaytimes).toEqual([oldScenery.daytime]);
    const bare = { ...old, scenery: undefined };
    adoptOpenMatch(to.app, { profileOf: () => null, records: true, openMenu: noop }, bare, rebuilt!, null, { daytime: 'dusk', weekendFactor: 1, bot: last.bot, ticketId: null });
    expect(to.app.session.setDaytimes).toEqual(['dusk']);
    expect(to.app.session.arena).toBeUndefined();
  });
});
