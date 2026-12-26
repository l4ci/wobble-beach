import { describe, expect, it } from 'vitest';
import type { OnlinePhase } from '../../../src/config/online-view';
import { matchLiveness, matchRuns, type LivenessSource, type MatchLiveness } from '../../../src/game/match-liveness';
import { PHASES } from '../../../src/sim/phase-class';
import type { Phase } from '../../../src/sim/types';

const none: MatchLiveness = { present: false, live: false, paused: false, ended: false };
const running: MatchLiveness = { present: true, live: true, paused: false, ended: false };
const held: MatchLiveness = { present: true, live: true, paused: true, ended: false };
const finished: MatchLiveness = { present: true, live: false, paused: false, ended: true };

const offline = (phase: Phase, pausedFrom: Phase | null = null): LivenessSource =>
  ({ mode: 'bot', pausedFrom, match: { phase }, online: { phase: 'idle', pauseLocal: null } });
const online = (phase: OnlinePhase, pauseLocal: 'menu' | null = null, match: Phase = 'play'): LivenessSource =>
  ({ mode: 'online', pausedFrom: null, match: { phase: match }, online: { phase, pauseLocal } });

describe('matchLiveness: offline phases', () => {
  const table: Record<Phase, MatchLiveness> = {
    menu: none, tourney: none,
    countdown: running, serve: running, play: running, point: running, setend: running,
    paused: held, over: finished,
  };
  it('covers every sim phase', () => { expect(Object.keys(table).sort()).toEqual([...PHASES].sort()); });
  it.each(PHASES.map(p => [p, table[p]] as const))('%s', (phase, want) => {
    expect(matchLiveness(offline(phase, phase === 'paused' ? 'play' : null))).toEqual(want);
  });
  it('a pause over the result screen is paused and ended, not live', () => {
    expect(matchLiveness(offline('paused', 'over'))).toEqual({ present: true, live: false, paused: true, ended: true });
  });
  it('the online fields do not count outside online mode', () => {
    expect(matchLiveness({ ...offline('menu'), online: { phase: 'playing', pauseLocal: 'menu' } })).toEqual(none);
  });
});

describe('matchLiveness: online phases', () => {
  const table: Record<OnlinePhase, [LivenessSource, MatchLiveness]> = {
    idle: [online('idle', null, 'menu'), none],
    playing: [online('playing'), running],
    'paused-local': [online('paused-local', 'menu'), held],
    'paused-remote': [online('paused-remote'), running],
    reconnecting: [online('reconnecting'), running],
    ended: [online('ended', null, 'over'), finished],
  };
  it.each(Object.entries(table))('%s', (_phase, [source, want]) => {
    expect(matchLiveness(source)).toEqual(want);
  });
  it('this side stays paused while the link is lost', () => {
    expect(matchLiveness(online('reconnecting', 'menu'))).toEqual(held);
  });
  it('an ended match is never paused, even if the local pause was not cleared', () => {
    expect(matchLiveness(online('ended', 'menu', 'over'))).toEqual(finished);
  });
  it('an online match is live whatever the sim phase shows', () => {
    expect(matchLiveness(online('playing', null, 'over'))).toMatchObject({ live: true, ended: false });
  });
  it('online, the sim pause phase is not a pause of this side', () => {
    expect(matchLiveness(online('ended', null, 'paused'))).toMatchObject({ paused: false, ended: true });
  });
});

describe('matchRuns', () => {
  it('holds in every pause, on a lost link and without a match', () => {
    for (const s of [offline('menu'), offline('tourney'), offline('paused', 'play'), offline('paused', 'over'), { ...offline('play'), attract: {} as never },
      online('paused-local', 'menu'), online('paused-remote'), online('reconnecting'), online('idle', null, 'menu')]) expect(matchRuns(s), JSON.stringify(s)).toBe(false);
  });
  it('runs in play, between points and over a result', () => {
    for (const s of [offline('countdown'), offline('point'), offline('over'), online('playing'), online('playing', null, 'over'), online('ended', null, 'over')]) expect(matchRuns(s), JSON.stringify(s)).toBe(true);
  });
});
