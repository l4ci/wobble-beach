import { describe, expect, it } from 'vitest';
import { resimulate } from '@wobble/shared/match';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { giveUp, giveUpLeaves, newGame, pauseGame, pointPlayed, tickGame, type MatchTicketEnd, type SessionDeps } from '../../../src/game/session';
import { matchReplayRules } from '../../../src/game/match-rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { quantDrag } from '../../../src/sim/input-grid';
import { mathRng, seededRng } from '../../../src/sim/rng';
import type { Phase } from '../../../src/sim/types';

// #2410 PR B: the log a real client uploads at a give-up re-simulates, on the server's own code, to the checksum the client sends.
// Nothing here is built by hand: the match starts through `newGame` on a ticket, ticks through `tickGame` and pauses and gives up
// through the session functions; only the controls are scripted.
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};
const TICKET = { id: 'ticket-1', seed: 424242, initialFrame: 4321 };

function rig(mode: 'bot' | '2p' | 'tournament' = 'bot') {
  const rng = seededRng(7), app = createAppState({ createFxState, rng }), s = app.session;
  s.mode = mode; s.level = 1; for (const l of [0, 1, 2]) s.streaks[l] = { cur: 0, best: 0 }; s.devs = ['wasd', 'arrows']; s.match.frame = 100;
  const ended: MatchTicketEnd[] = [];
  const deps = {
    rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop, ticket: TICKET,
    ticketEnded: (e: MatchTicketEnd) => { ended.push(e); },
  } as unknown as SessionDeps;
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: noop, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  // A scripted player that chases the ball and jumps, so points are played and the sim does real work.
  const controls = () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y < 400 }, idle] as never;
  const tick = (n: number) => { for (let i = 0; i < n; i++) tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks }); };
  return { app, s, deps, ended, tick };
}

/** Plays until the first point is on the board, then `more` frames; the scripted player scores within a few hundred frames. */
function playPoint(r: ReturnType<typeof rig>, more = 0): number {
  let n = 0;
  while (!pointPlayed(r.s.match) && n < 6000) { r.tick(1); n++; }
  expect(pointPlayed(r.s.match)).toBe(true);
  r.tick(more);
  return n + more;
}

describe('the log a real client uploads at a give-up (#2410)', () => {
  it.each([0, 1, 30, 200, 600, 1500])('re-simulates to the checksum the client sends, %i frames after the first point, with no finish', more => {
    const r = rig();
    expect(newGame(r.app, r.deps as never)).toBe(true);
    const frames = playPoint(r, more);
    expect(r.s.match.phase).not.toBe('over');
    pauseGame(r.app, r.deps);
    expect(giveUp(r.app, r.deps, 0)).toBe(true);
    expect(r.ended).toHaveLength(1);
    const up = r.ended[0]!;
    expect(up).toMatchObject({ id: TICKET.id, giveUp: { seat: 0 } });
    expect(up.frames).toHaveLength(frames);
    const outcome = resimulate({ seed: TICKET.seed, initialFrame: TICKET.initialFrame, rules: matchReplayRules(r.s), frames: up.frames });
    expect(outcome.finish).toBeNull();
    expect(outcome.ticks).toBe(up.frames.length);
    expect(outcome.checksum >>> 0).toBe(up.checksum);
    expect(pointPlayed(outcome.state)).toBe(true);
  });

  it('holds for the phases a match pauses in once a point was played: serve, play and the point end', () => {
    const seen = new Set<Phase>();
    for (let more = 0; more < 900; more += 7) {
      const r = rig();
      newGame(r.app, r.deps as never);
      playPoint(r, more);
      const phase = r.s.match.phase;
      pauseGame(r.app, r.deps);
      if (r.s.match.phase !== 'paused') continue;
      seen.add(phase);
      expect(giveUp(r.app, r.deps, 0), `${phase} +${more}`).toBe(true);
      const up = r.ended[0]!;
      const outcome = resimulate({ seed: TICKET.seed, initialFrame: TICKET.initialFrame, rules: matchReplayRules(r.s), frames: up.frames });
      expect(outcome.checksum >>> 0, `${phase} +${more}`).toBe(up.checksum);
    }
    // Not vacuous: the sweep paused in more than one phase.
    expect(seen.size).toBeGreaterThan(1);
  });

  it('holds for a two-player match', () => {
    const r = rig('2p');
    newGame(r.app, r.deps as never);
    playPoint(r, 100);
    pauseGame(r.app, r.deps);
    giveUp(r.app, r.deps, null);
    const up = r.ended[0]!;
    expect(up.giveUp).toEqual({ seat: null });
    expect(resimulate({ seed: TICKET.seed, initialFrame: TICKET.initialFrame, rules: matchReplayRules(r.s), frames: up.frames }).checksum >>> 0).toBe(up.checksum);
  });
});

describe('a give-up before the first point (#2410)', () => {
  it.each([0, 5, 60, 200])('after %i frames with no point on the board the client uploads nothing and does not give up', frames => {
    const r = rig();
    newGame(r.app, r.deps as never);
    r.tick(frames);
    expect(pointPlayed(r.s.match)).toBe(false);
    pauseGame(r.app, r.deps);
    expect(giveUpLeaves(r.app)).toBe(true);
    expect(giveUp(r.app, r.deps, 0)).toBe(false);
    expect(r.ended).toHaveLength(0);
    expect(r.s.giveUp).toBeNull();
  });
});
