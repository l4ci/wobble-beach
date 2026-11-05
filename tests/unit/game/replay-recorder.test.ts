import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

import { gameOver, newGame, onMatchRestarted, pauseGame, resumeGame, tickGame, type SessionDeps } from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { mathRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';
import { configFromRules, replayMatch } from '../../../src/sim/replay';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { decodeReplay, type ReplayDoc } from '../../../src/storage/replay-codec';
import { ReplayStore } from '../../../src/storage/replay-store';
import { ReplayService } from '../../../src/app/replay-service';
import { startRun, nextMatch } from '../../../src/tournament/run';
import { newPlayerStats } from '../../../src/tournament/model';

it('starts a local replay with its own seeded RNG and preserves the scene frame', () => {
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 3 });
  app.session.match.frame = 999;
  newGame(app, { rng: seededRng(2), ballStyleCount: 3, profileOf: () => null });
  expect(app.session.match.frame).toBe(999);
  expect(app.session).toHaveProperty('localRng');
});


const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};
function setup(mode: 'bot' | '2p' | 'tournament' | 'bots') {
  const rng = seededRng(31), app = createAppState({ rng, ballStyleCount: 3 }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = mode; s.devs = ['wasd', 'arrows']; s.turbo = true; s.level = 1;
  s.custom.on = true; s.custom.points = 1; s.custom.deuce = false;
  if (mode === 'tournament') {
    s.tour.players = ['A', 'B'].map((name, i) => ({ name, color: i ? 'Blau' : 'Orange', device: i ? 'arrows' : 'wasd', profileId: null, stats: newPlayerStats() }));
    startRun(s.tour, rng); nextMatch(s.tour);
  }
  const docs: ReplayDoc[] = [], kv = new Map<string, string>();
  const service = new ReplayService(new ReplayStore({ get: k => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); }, remove: k => { kv.delete(k); }, keys: () => [...kv.keys()] }));
  const deps: SessionDeps = { rng, ballStyleCount: 3, profileOf: () => null,
    burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: `replay-${docs.length}`, createdAt: docs.length, build: 'test' }), save: doc => { docs.push(doc); service.onMatchEnd(doc); } },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => gameOver(app, winner, s.match.stats, deps), onNextSet: noop,
    onMatchRestarted: () => onMatchRestarted(app, deps), onTournamentDue: noop,
  };
  const controls = vi.fn(() => [mode === 'tournament' ? { ...idle, dragX: s.match.ball.x - 35, jump: true } : idle, idle] as const);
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
    expect(doc.rules.mode).toBe(mode); expect(service.list()[0].id).toBe(doc.id);
    const log = decodeReplay(doc), cfg = configFromRules(log.rules), rng = seededRng(log.seed);
    const m = newMatchState(doc.colors, doc.names); m.frame = log.initialFrame ?? 0; restartMatch(m, cfg, rng);
    const marks: ReplayDoc['marks'] = [];
    log.frames.forEach((frames, i) => { for (const e of stepMatch(m, cfg, frames, rng)) if (e.kind === 'point') marks.push({ tick: i + 1, side: e.winner, score: [...m.score] }); });
    expect(doc.marks).toEqual(marks); expect(marks.length).toBeGreaterThan(0);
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
    console.log('AC-2 branch: six finished matches, stored=5, oldest=replay-1');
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
  app.session.mode = 'online'; app.session.match.phase = 'over';
  gameOver(app, 0, app.session.match.stats, deps);
  expect(docs).toHaveLength(0);
  expect(app.session.replayRecorder).toBeNull();
});
