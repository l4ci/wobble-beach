import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { adoptOpenMatch, rebuildMatch, type OpenMatchSnapshot } from '../../../src/game/open-match';
import { newRun, runRivalAt } from '../../../src/game/run';
import { selectRunMatch } from '../../../src/game/run-match';
import { gameOver, newGame, pauseGame, resumeGame, tickGame, type MatchTicketEnd, type SessionDeps } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { decodeReplay, type ReplayDoc } from '../../../src/storage/replay-codec';
import { padPlayer } from './pad-player';

// #3066: a gamepad is read inside the tick, so its pause comes between the input and the step of that tick.
const noop = () => {};
type Mode = 'bot' | '2p' | 'run';

function rig(mode: Mode = 'bot') {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = mode === '2p' ? '2p' : 'bot'; s.level = 1; s.devs = mode === '2p' ? ['gamepad', 'gamepad'] : ['auto', 'auto'];
  s.custom.on = true; s.custom.points = 5; s.custom.deuce = false;
  if (mode === 'run') selectRunMatch(s, { seed: 9, rules: { v: 1, step: 4, picks: ['feet', 'start'] }, rival: runRivalAt(newRun(9).seed, 4, 'random') });
  const docs: ReplayDoc[] = [], ends: MatchTicketEnd[] = [], writes: OpenMatchSnapshot[] = [];
  const deps: SessionDeps = {
    rng, profileOf: () => null, inputEnvironment: () => ({ hasFine: true, hasCoarse: false, hasTilt: false, gamepads: 2 }), ticket: mode === 'run' ? null : { id: 'ticket-1', seed: 424242, initialFrame: 5, weekendFactor: 1 },
    burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: 'replay-1', createdAt: 1, build: 'test' }), save: doc => { docs.push(doc); } },
    ticketEnded: end => { ends.push(end); },
    openMatch: { write: w => { writes.push(w); }, clear: noop },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => gameOver(app, winner, s.match.stats, deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  const player = padPlayer(app, () => pauseGame(app, deps));
  const tick = (n = 1) => { for (let i = 0; i < n && s.match.phase !== 'over'; i++) tickGame(app, { rng: mathRng, controls: player.controls, updateDecor: noop, sinks, openMatch: deps.openMatch }); };
  const until = (phase: string) => { for (let i = 0; i < 100_000 && s.match.phase !== phase; i++) tick(); expect(s.match.phase).toBe(phase); };
  const resume = () => { player.closeMenu(); resumeGame(app, deps); };
  return { app, s, deps, docs, ends, writes, player, tick, until, resume };
}
type Rig = ReturnType<typeof rig>;

/** What asks for the pause, and what puts the device back before the match goes on. */
const CAUSES: Record<string, { pause(r: Rig): void; back(r: Rig): void }> = {
  'the pause button of the gamepad': { pause: r => { r.player.start(true); r.tick(); }, back: r => r.player.start(false) },
  'a held pause button': { pause: r => { r.player.start(true); r.tick(); }, back: noop },
  'a lost gamepad': { pause: r => { r.player.unplug(0); r.tick(); }, back: r => r.player.plug() },
  // Key, touch and the hidden tab are events of the page: they come between two ticks.
  'a pause between two ticks': { pause: r => pauseGame(r.app, r.deps), back: noop },
  'a hidden tab': { pause: r => pauseGame(r.app, r.deps, 'focus'), back: noop },
};

/** The state a pause must not touch: the match, its length in the logs and its frame number. */
const at = (r: Rig) => ({ frame: r.s.match.frame, length: r.s.record?.ticket?.frames.length, ball: { ...r.s.match.ball }, timer: r.s.match.timer });

function expectWhole(r: Rig): void {
  const live = checksumMatch(r.s.match), doc = JSON.parse(JSON.stringify(r.docs[0])) as ReplayDoc;
  expect(r.docs).toHaveLength(1);
  expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(live);
  expect(doc.finalChecksum).toBe(live);
  expect(r.ends).toHaveLength(1);
  expect(r.ends[0]!.frames).toHaveLength(doc.length);
  expect(r.ends[0]!.checksum).toBe(live >>> 0);
}

describe.each(Object.entries(CAUSES))('a local match after %s', (_, cause) => {
  it.each(['bot', '2p'] as const)('keeps the replay and the ticket log of a %s match right', mode => {
    const r = rig(mode);
    newGame(r.app, r.deps); r.until('play'); r.tick(20);
    const before = at(r);
    cause.pause(r);
    expect(r.s.match.phase).toBe('paused');
    r.tick(5);
    expect(at(r)).toEqual(before);
    cause.back(r); r.resume(); r.until('over');
    expectWhole(r);
  });

  it.each(['countdown', 'serve', 'point'] as const)('keeps the replay right when it comes in the phase %s', phase => {
    const r = rig();
    newGame(r.app, r.deps); r.until(phase); r.tick(3);
    cause.pause(r);
    expect(r.s.match.phase).toBe('paused');
    expect(r.s.pausedFrom).toBe(phase);
    cause.back(r); r.resume(); r.until('over');
    expectWhole(r);
  });

  it.each(['bot', 'run'] as const)('lets a %s match go on after a reload and a second pause', async mode => {
    const a = rig(mode);
    newGame(a.app, a.deps); a.until('play'); a.tick(20);
    cause.pause(a); cause.back(a); a.resume(); a.tick(300);
    cause.pause(a);
    const last = a.writes[a.writes.length - 1]!, rebuilt = await rebuildMatch(last.replay, async () => undefined);
    expect(rebuilt).not.toBeNull();
    const b = rig(mode);
    adoptOpenMatch(b.app, { profileOf: () => null, records: true, openMenu: noop }, last.replay, rebuilt!, last.variant,
      { daytime: last.daytime, weekendFactor: last.weekendFactor, bot: last.bot, ticketId: last.ticketId, ...(mode === 'run' && { rival: runRivalAt(newRun(9).seed, 4, 'random') }) });
    b.resume(); b.until('play'); b.tick(20);
    cause.pause(b); cause.back(b); b.resume(); b.tick(300);
    pauseGame(b.app, b.deps);
    expect(await rebuildMatch(b.writes[b.writes.length - 1]!.replay, async () => undefined)).not.toBeNull();
  });
});

it('pauses once for one press, and the held button neither pauses again nor jumps after the match goes on', () => {
  const r = rig();
  newGame(r.app, r.deps); r.until('play'); r.tick(20);
  r.player.start(true); r.tick(10);
  expect(r.player.pauses).toEqual(['play']);
  r.resume(); r.tick(300);
  expect(r.player.pauses).toEqual(['play']);
  r.player.start(false); r.tick(); r.player.start(true); r.tick();
  expect(r.player.pauses).toHaveLength(2);
});
