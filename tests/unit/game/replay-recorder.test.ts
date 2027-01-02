import { ReplayPlayer } from '../../../src/game/replay-player';
import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

import { gameOver, newGame, onMatchRestarted, pickSetDaytime, pauseGame, resumeGame, tickGame, type SessionDeps } from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { beginMatch } from '../../../src/game/match-lifecycle';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { quantDrag } from '../../../src/sim/input-grid';
import { mathRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';
import { configFromRules, replayMatch } from '../../../src/sim/replay';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { decodeReplay, type ReplayDoc } from '../../../src/storage/replay-codec';
import { ReplayStore } from '../../../src/storage/replay-store';
import { ReplayService } from '../../../src/app/replay-service';
import { recordResult, startRun, nextMatch } from '../../../src/tournament/run';
import { newPlayerStats } from '../../../src/tournament/model';

it('starts a local replay with its own seeded RNG and preserves the scene frame', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.frame = 999;
  newGame(app, { rng: seededRng(2), profileOf: () => null });
  expect(app.session.match.frame).toBe(999);
  expect(app.session.record?.rng).toBeTruthy();
});


const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};
function setup(mode: 'bot' | '2p' | 'tournament' | 'bots') {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = mode; s.devs = ['wasd', 'arrows']; s.turbo = true; s.level = 1;
  s.custom.on = true; s.custom.points = 5; s.custom.deuce = false;
  if (mode === 'tournament') {
    s.tour.players = ['A', 'B'].map((name, i) => ({ name, color: i ? 'Blau' : 'Orange', device: i ? 'arrows' : 'wasd', profileId: null, stats: newPlayerStats() }));
    startRun(s.tour, rng); nextMatch(s.tour);
  }
  const docs: ReplayDoc[] = [], kv = new Map<string, string>();
  const service = new ReplayService(new ReplayStore({ get: k => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); }, remove: k => { kv.delete(k); }, keys: () => [...kv.keys()] }));
  const deps: SessionDeps = { rng, profileOf: () => null,
    burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: `replay-${docs.length}`, createdAt: docs.length, build: 'test' }), save: doc => { docs.push(doc); service.onMatchEnd(doc); } },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => gameOver(app, winner, s.match.stats, deps), onNextSet: () => pickSetDaytime(app),
    onMatchRestarted: () => onMatchRestarted(app, deps), onTournamentDue: noop,
  };
  // dragX follows the ball every tick, as a moving mouse does; sampling quantizes it to whole px.
  const controls = vi.fn(() => {
    const dragX = quantDrag(s.match.ball.x - 35);
    return [mode === 'tournament' ? { ...idle, dragX, jump: true } : idle, idle] as const;
  });
  const tick = () => tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks });
  return { app, deps, docs, service, tick, controls };
}

describe('local match recording through tickGame', () => {
  for (const mode of ['bot', '2p', 'tournament', 'bots'] as const) it(`records a finished ${mode} match with an identical decoded checksum`, () => {
    const { app, deps, docs, service, tick } = setup(mode);
    // Exercise a dirty previous match; host-held nested references must survive the new start.
    app.session.match.frame = 998; app.session.match.ball.ang = 45; app.session.match.bots[0].hitCd = 99;
    const ball = app.session.match.ball, blobs = app.session.match.blobs;
    expect(newGame(app, deps)).toBe(true);
    expect(app.session.match.ball).toBe(ball); expect(app.session.match.blobs).toBe(blobs);
    for (let i = 0; i < 150_000 && docs.length === 0; i++) tick();
    expect(docs).toHaveLength(1);
    const doc = JSON.parse(JSON.stringify(docs[0])) as ReplayDoc;
    const live = checksumMatch(app.session.match);
    expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(live);
    expect(doc.finalChecksum).toBe(live);
    expect(doc).toHaveProperty('initialFrame', 998);
    expect(doc.rules.simVersion).toBe(7);
    expect(doc.rules.mode).toBe(mode); expect(service.list()[0].id).toBe(doc.id);
    const log = decodeReplay(doc), cfg = configFromRules(log.rules), rng = seededRng(log.seed);
    const m = newMatchState(doc.colors, doc.names); m.frame = log.initialFrame ?? 0; restartMatch(m, cfg, rng);
    const marks: ReplayDoc['marks'] = [];
    log.frames.forEach((frames, i) => { for (const e of stepMatch(m, cfg, frames, rng)) if (e.kind === 'point') marks.push({ tick: i + 1, side: e.winner, score: [...m.score] }); });
    expect(doc.marks).toEqual(marks); expect(marks.length).toBeGreaterThan(0);
  });

  it.each([[['weekFairy']], [[]]] as const)('records the seasons the match started with (#2950): %j', seasons => {
    const { app, deps } = setup('bot');
    newGame(app, { ...deps, seasons: () => [...seasons] });
    expect(app.session.record!.snapshot(app.session.match, 'play')!.scenery!.seasons).toEqual(seasons);
  });

  it('replays a standard match with the same arena and lighting through breaks and backward seeks', async () => {
    const { app, deps, docs, tick } = setup('bot'), s = app.session;
    s.custom.on = false; s.setsMode = 3;
    newGame(app, deps);
    const { arena, daytime } = s;
    let end = 0, next = 0;
    for (let i = 1; i < 100_000 && !docs.length; i++) {
      tick();
      if (s.match.phase === 'setend' && !next) {
        end = i;
        expect(s.daytime).toBe(daytime);
      } else if (end && !next) {
        next = i;
        expect(s.daytime).not.toBe(daytime);
        expect(s.arena).toBe(arena);
      }
    }
    expect(next).toBeGreaterThan(0);
    const doc = docs[0], player = new ReplayPlayer();
    expect(doc.scenery?.arena).toBe(arena);
    await player.load(doc);
    player.seek(doc.length); expect(player.daytime).toBe(s.daytime);
    player.seek(next); expect(player.daytime).toBe(s.setDaytimes[1]);
    player.seek(end); expect(player.daytime).toBe(daytime);
    player.seek(0); expect(player.daytime).toBe(daytime);
  });

  it('records six finished matches, retains the latest five, and omits paused ticks', () => {
    const { app, deps, docs, service, tick, controls } = setup('2p');
    for (let n = 0; n < 6; n++) {
      newGame(app, deps);
      tick(); const frame = app.session.match.frame, sampled = controls.mock.calls.length;
      pauseGame(app, deps); for (let i = 0; i < 10; i++) tick(); resumeGame(app, deps);
      expect(app.session.match.frame).toBe(frame); expect(controls.mock.calls.length).toBe(sampled);
      for (let i = 0; i < 10_000 && docs.length <= n; i++) tick();
      expect(docs).toHaveLength(n + 1);
      expect(checksumMatch(replayMatch(decodeReplay(docs[n])))).toBe(docs[n].finalChecksum);
    }
    expect(service.list().map(d => d.id)).toEqual(['replay-5', 'replay-4', 'replay-3', 'replay-2', 'replay-1']);
  });

  it('gives an automatic bot rematch its own replay and fresh seed', () => {
    const { app, deps, docs, tick } = setup('bots');
    newGame(app, deps);
    for (let i = 0; i < 150_000 && docs.length < 2; i++) tick();
    expect(docs).toHaveLength(2);
    expect(docs[0].seed).not.toBe(docs[1].seed);
    for (const doc of docs) expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(doc.finalChecksum);
  });

  it('refuses an unseeded source before producing a document', () => {
    const r = new ReplayRecorder(), { app, deps } = setup('bot'); newGame(app, deps);
    const s = app.session;
    expect(() => r.start(1, { mode: 'bot', custom: s.custom, turbo: false, setsMode: 1 }, {
      id: 'bad', createdAt: 0, build: 'test', names: s.playerNames, skins: s.skins, faces: s.faces,
      colors: [['a', 'b'], ['c', 'd']], ballStyle: 0,
    }, mathRng)).toThrow(/seeded rng/);
    expect(() => r.finish(s.match)).toThrow();
  });
});

it('does not save an unfinished local recording when switching to an online result', () => {
  const { app, deps, docs } = setup('bot');
  newGame(app, deps);
  beginMatch(app.session); app.session.mode = 'online'; app.session.match.phase = 'over';   // as an online start does
  gameOver(app, 0, app.session.match.stats, deps);
  expect(docs).toHaveLength(0);
  expect(app.session.record).toBeNull();
});

describe('replay failures preserve the match lifecycle', () => {
  for (const mode of ['bot', 'tournament'] as const) {
    for (const failure of ['finish', 'save'] as const) it(`keeps ${mode} awards and result effects when ${failure} throws`, () => {
      const { app, deps, tick } = setup(mode);
      const error = new Error('Invalid replay data');
      const warning = vi.spyOn(console, 'warn').mockImplementation(noop);
      const result = vi.fn(), tournament = vi.fn(), streak = vi.fn(), confetti = vi.fn(), buzz = vi.fn();
      deps.recordProfileGame = result; deps.tourRecord = tournament; deps.saveStreak = streak;
      deps.burstConfetti = confetti; deps.buzz = buzz;
      try {
        newGame(app, deps);
        if (failure === 'finish') vi.spyOn(ReplayRecorder.prototype, 'finish').mockImplementationOnce(() => { throw error; });
        else deps.replay!.save = () => { throw error; };
        expect(() => {
          for (let i = 0; i < 150_000 && app.session.match.phase !== 'over'; i++) tick();
        }).not.toThrow();
        expect(app.session.match.phase).toBe('over');
        expect(result).toHaveBeenCalledExactlyOnceWith(expect.any(Number), app.session.match.stats);
        // A bot win over the idle player plays no confetti (#2162); every other end still bursts once.
        const botWon = mode === 'bot' && result.mock.calls[0]![0] === 1;
        expect(confetti).toHaveBeenCalledTimes(botWon ? 0 : 1); expect(buzz).toHaveBeenCalledOnce();
        expect(app.session.hud.zoomFx).not.toBeNull();
        if (mode === 'tournament') expect(tournament).toHaveBeenCalledExactlyOnceWith(expect.any(Number), app.session.match.stats);
        else expect(streak).toHaveBeenCalledExactlyOnceWith(app.session.level, app.session.streaks[app.session.level]);
        expect(app.session.record!.snapshot(app.session.match, 'play')).toBeNull();
        expect(warning).toHaveBeenCalledWith(expect.stringContaining('Replay'), error);
      } finally { vi.restoreAllMocks(); }
    });
  }

  it('disables a throwing per-tick recorder and still dispatches the final game events', () => {
    const { app, deps, tick } = setup('bot'), error = new Error('record failed');
    const warning = vi.spyOn(console, 'warn').mockImplementation(noop), result = vi.fn();
    deps.recordProfileGame = result;
    try {
      newGame(app, deps);
      vi.spyOn(ReplayRecorder.prototype, 'record').mockImplementationOnce(() => { throw error; });
      const rng = app.session.record!.rng;
      expect(() => tick()).not.toThrow();
      expect(app.session.record!.snapshot(app.session.match, 'play')).toBeNull();
      expect(app.session.record!.rng).toBe(rng);
      for (let i = 0; i < 150_000 && app.session.match.phase !== 'over'; i++) tick();
      expect(result).toHaveBeenCalledOnce();
      expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Replay'), error);
    } finally { vi.restoreAllMocks(); }
  });

  it.each(['start', 'metadata'])('starts a playable seeded match when replay %s throws', failure => {
    const { app, deps, tick } = setup('bot'), error = new Error('start failed');
    const warning = vi.spyOn(console, 'warn').mockImplementation(noop);
    try {
      if (failure === 'start') vi.spyOn(ReplayRecorder.prototype, 'start').mockImplementation(() => { throw error; });
      else deps.replay!.meta = () => { throw error; };
      expect(() => expect(newGame(app, deps)).toBe(true)).not.toThrow();
      expect(app.session.match.phase).toBe('countdown');
      expect(app.session.record!.snapshot(app.session.match, 'play')).toBeNull();
      expect(app.session.record!.rng).not.toBeNull();
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('Replay'), error);
      for (let i = 0; i < 150_000 && app.session.match.phase !== 'over'; i++) tick();
      expect(app.session.match.phase).toBe('over');
    } finally { vi.restoreAllMocks(); }
  });
});


it('stores three tournament matches with their bracket round and distinct match labels (#380 AC-3)', () => {
  const { app, deps, service, docs, tick } = setup('tournament'), tour = app.session.tour;
  tour.players = ['A', 'B', 'C', 'D'].map((name, i) => ({ name, color: i % 2 ? 'Blau' : 'Orange', device: i % 2 ? 'arrows' : 'wasd', profileId: null, stats: newPlayerStats() }));
  startRun(tour, seededRng(12));
  // The bronze match is optional; this fixture runs only the two semifinals and final.
  tour.order = tour.order.filter(m => m !== tour.third); tour.third = null;
  deps.tourRecord = (winner, stats) => recordResult(tour, { winIdx: winner as 0 | 1, score: app.session.match.score, points: app.session.match.score, sets: app.session.match.sets, setsMode: 1, stats });
  const expected: NonNullable<ReplayDoc['tournament']>[] = [];
  while (nextMatch(tour)) {
    expected.push({ round: tour.cur!.m.label, matchIndex: tour.order.indexOf(tour.cur!.m) });
    newGame(app, deps);
    for (let i = 0; i < 150_000 && app.session.match.phase !== 'over'; i++) tick();
    expect(app.session.match.phase).toBe('over');
  }
  expect(service.list()).toHaveLength(3);
  const metadata = docs.map(d => d.tournament);
  expect(metadata).toEqual(expected);
  expect(new Set(metadata.map(m => JSON.stringify(m))).size).toBe(3);
  for (const doc of docs) expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(doc.finalChecksum);
});

it('adds no frames for a long pause and reaches the live checksum (#380 AC-4)', () => {
  const { app, deps, docs, tick } = setup('2p');
  newGame(app, deps);
  const start = app.session.match.frame;
  for (let i = 0; i < 20; i++) tick();
  pauseGame(app, deps);
  for (let i = 0; i < 600; i++) tick();
  expect(app.session.match.frame).toBe(start + 20);
  resumeGame(app, deps);
  for (let i = 0; i < 10_000 && !docs.length; i++) tick();
  expect(docs).toHaveLength(1);
  expect(docs[0].length).toBe(app.session.match.frame - start);
  expect(checksumMatch(replayMatch(decodeReplay(docs[0])))).toBe(checksumMatch(app.session.match));
});
