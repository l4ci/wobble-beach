import { describe, expect, it } from 'vitest';
import { resimulate } from '@wobble/shared/match';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { giveUp, newGame, pauseGame, tickGame, type MatchTicketEnd, type SessionDeps } from '../../../src/game/session';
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
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: noop, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  // A scripted player that chases the ball and jumps, so points are played and the sim does real work.
  const controls = () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y < 400 }, idle] as never;
  const tick = (n: number) => { for (let i = 0; i < n; i++) tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks }); };
  return { app, s, deps, ended, tick };
}

describe('the log a real client uploads at a give-up (#2410)', () => {
  it.each([5, 60, 200, 600, 1500, 3000])('re-simulates to the checksum the client sends, after %i frames, with no finish', frames => {
    const r = rig();
    expect(newGame(r.app, r.deps as never)).toBe(true);
    r.tick(frames);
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
  });

  it('holds for the phases a match pauses in: countdown, serve, play and the point end', () => {
    const seen = new Set<Phase>();
    for (let frames = 1; frames < 1200; frames += 7) {
      const r = rig();
      newGame(r.app, r.deps as never);
      r.tick(frames);
      const phase = r.s.match.phase;
      pauseGame(r.app, r.deps);
      if (r.s.match.phase !== 'paused') continue;
      seen.add(phase);
      giveUp(r.app, r.deps, 0);
      const up = r.ended[0]!;
      const outcome = resimulate({ seed: TICKET.seed, initialFrame: TICKET.initialFrame, rules: matchReplayRules(r.s), frames: up.frames });
      expect(outcome.checksum >>> 0, `${phase} after ${frames} frames`).toBe(up.checksum);
    }
    // Not vacuous: the sweep paused in more than one phase.
    expect(seen.size).toBeGreaterThan(2);
  });

  it('holds for a two-player match', () => {
    const r = rig('2p');
    newGame(r.app, r.deps as never);
    r.tick(400);
    pauseGame(r.app, r.deps);
    giveUp(r.app, r.deps, null);
    const up = r.ended[0]!;
    expect(up.giveUp).toEqual({ seat: null });
    expect(resimulate({ seed: TICKET.seed, initialFrame: TICKET.initialFrame, rules: matchReplayRules(r.s), frames: up.frames }).checksum >>> 0).toBe(up.checksum);
  });
});

describe('a give-up before the first tick (#2410)', () => {
  it('hands over an empty log: the client counts the game, nothing is uploaded', () => {
    const r = rig();
    newGame(r.app, r.deps as never);
    pauseGame(r.app, r.deps);
    expect(giveUp(r.app, r.deps, 0)).toBe(true);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]!.frames).toHaveLength(0);
  });
});
