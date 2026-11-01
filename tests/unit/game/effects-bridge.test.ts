import { describe, expect, it } from 'vitest';
import { handleSimEvents, type EffectSinks } from '../../../src/game/effects-bridge';
import type { HudState } from '../../../src/render/hud';
import type { GameMode } from '../../../src/config/rules';
import { QUIPS } from '../../../src/data/quips';
import type { MatchStats } from '../../../src/sim/types';
import { tickFaces, type FaceState } from '../../../src/game/faces';

function setup(mode: GameMode = 'bot', rand = () => 0) {
  const calls: unknown[][] = [];
  const rec = (name: string) => (...a: unknown[]) => { calls.push([name, ...a]); };
  const hud: HudState = { message: '', msgTimer: 0, reason: '', reasonTimer: 0, scoreFx: null, zoomFx: null };
  const faces: [FaceState, FaceState] = [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }];
  const sinks: EffectSinks = {
    hud, faces, mode: () => mode, rand,
    thump: rec('thump'), jingle: rec('jingle'), beep: rec('beep'), buzz: rec('buzz'),
    audioCtx: () => ({ currentTime: 1 } as unknown as AudioContext),
    noiseBurst: rec('noiseBurst') as EffectSinks['noiseBurst'],
    spawnParticles: rec('spawnParticles'), sandSpray: rec('sandSpray'), landNear: rec('landNear'),
    blobColor: i => (i === 0 ? '#aaa' : '#bbb'), nameOf: i => (i === 0 ? 'Eins' : 'Zwei'),
    onGameOver: rec('onGameOver'), onNextSet: rec('onNextSet'),
    onMatchRestarted: rec('onMatchRestarted'), onTournamentDue: rec('onTournamentDue'),
  };
  return { calls, hud, sinks, faces };
}
const names = (calls: unknown[][]) => calls.map(c => c[0]);

describe('handleSimEvents', () => {
  it('hit smash: thump, noiseBurst, buzz(25), particles(12)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 0, smash: true, x: 5, y: 6 }], sinks);
    expect(names(calls)).toEqual(['thump', 'noiseBurst', 'buzz', 'spawnParticles']);
    expect(calls[0]).toEqual(['thump', 200]);
    expect(calls[2]).toEqual(['buzz', 25]);
    expect(calls[3]).toEqual(['spawnParticles', 5, 6, '#aaa', 12]);
  });
  it('hit smash by idx 1 uses 170', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 1, smash: true, x: 0, y: 0 }], sinks);
    expect(calls[0]).toEqual(['thump', 170]);
  });
  it('hit non-smash: thump(240), buzz(12), particles(6)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 0, smash: false, x: 1, y: 2 }], sinks);
    expect(calls).toEqual([['thump', 240], ['buzz', 12], ['spawnParticles', 1, 2, '#aaa', 6]]);
  });
  it('point: jingle, buzz, particles, scoreFx, quip from the bot list, reason', () => {
    const { calls, hud, sinks } = setup('bot', () => 0.99);
    handleSimEvents([{ kind: 'point', winner: 1, reason: 'Boden', greedy: true, x: 3, y: 4 }], sinks);
    expect(names(calls)).toEqual(['jingle', 'buzz', 'spawnParticles']);
    expect(calls[1]).toEqual(['buzz', 40]);
    expect(calls[2]).toEqual(['spawnParticles', 3, 4, '#fff', 14]);
    expect(hud.scoreFx).toEqual({ idx: 1, t: 22 });
    expect(hud.zoomFx).toEqual({ text: QUIPS.botGreedy[Math.floor(0.99 * QUIPS.botGreedy.length)], color: '#bbb', t: 0 });
    expect(hud.reason).toBe('Boden');
    expect(hud.reasonTimer).toBe(110);
  });
  it('point list depends on mode and greedy', () => {
    const pick = (mode: GameMode, winner: 0 | 1, greedy: boolean) => {
      const { hud, sinks } = setup(mode, () => 0);
      handleSimEvents([{ kind: 'point', winner, reason: '', greedy, x: 0, y: 0 }], sinks);
      return hud.zoomFx?.text;
    };
    expect(pick('2p', 0, true)).toBe(QUIPS.gift2p[0]);
    expect(pick('2p', 1, false)).toBe(QUIPS.player[0]);
    expect(pick('bot', 0, true)).toBe(QUIPS.playerGift[0]);
    expect(pick('bot', 0, false)).toBe(QUIPS.player[0]);
    expect(pick('bot', 1, false)).toBe(QUIPS.bot[0]);
  });
  it('setEnd writes a held zoom and clears the reason', () => {
    const { hud, sinks } = setup();
    hud.reason = 'x'; hud.reasonTimer = 5;
    handleSimEvents([{ kind: 'setEnd', winner: 1 }], sinks);
    expect(hud.zoomFx).toEqual({ text: 'SATZ FÜR\nZWEI!', color: '#bbb', t: 0, hold: true });
    expect(hud.reason).toBe(''); expect(hud.reasonTimer).toBe(0);
  });
  it('gameOver forwards winner and stats', () => {
    const { calls, sinks } = setup();
    const stats = { longest: 1 } as MatchStats;
    handleSimEvents([{ kind: 'gameOver', winner: 0, stats }], sinks);
    expect(calls).toEqual([['onGameOver', 0, stats]]);
  });
  it('nextSet clears zoom then notifies', () => {
    const { calls, hud, sinks } = setup();
    hud.zoomFx = { text: 'a', color: 'b', t: 1 };
    handleSimEvents([{ kind: 'nextSet' }], sinks);
    expect(hud.zoomFx).toBeNull(); expect(names(calls)).toEqual(['onNextSet']);
  });
  it('countdownTick and serveStart', () => {
    const { calls, hud, sinks } = setup();
    handleSimEvents([{ kind: 'countdownTick', n: 2 }], sinks);
    expect(hud.zoomFx).toEqual({ text: '2', color: '#ffffff', t: 0 });
    expect(calls).toEqual([['beep', 660, 0.08, 'triangle', 0.1]]);
    handleSimEvents([{ kind: 'serveStart' }], sinks);
    expect(hud.zoomFx?.text).toBe("LOS GEHT'S!");
  });
  it('matchRestarted and tournamentDue call their sinks', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'matchRestarted' }, { kind: 'tournamentDue' }], sinks);
    expect(names(calls)).toEqual(['onMatchRestarted', 'onTournamentDue']);
  });
  it('jump/land/wall/net', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'jump', idx: 0, x: 7 }, { kind: 'land', idx: 1, x: 8 }, { kind: 'wall' }, { kind: 'net' }], sinks);
    expect(calls).toEqual([['sandSpray', 7, 8, false], ['sandSpray', 8, 16, true], ['landNear', 8], ['beep', 220, 0.04, 'sine'], ['beep', 300, 0.05, 'sine']]);
  });

  describe('faces', () => {
    const stats = {} as MatchStats;
    it('jump sets jump (-1), land clears it', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'jump', idx: 1, x: 0 }], sinks);
      expect(faces[1]).toEqual({ kind: 'jump', framesLeft: -1 });
      handleSimEvents([{ kind: 'land', idx: 1, x: 0 }], sinks);
      expect(faces[1]).toEqual({ kind: 'neutral', framesLeft: 0 });
    });
    it('hit smash sets smash 20, non-smash does not', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'hit', idx: 0, smash: false, x: 0, y: 0 }], sinks);
      expect(faces[0].kind).toBe('neutral');
      handleSimEvents([{ kind: 'hit', idx: 0, smash: true, x: 0, y: 0 }], sinks);
      expect(faces[0]).toEqual({ kind: 'smash', framesLeft: 20 });
    });
    it('point: winner cheers, loser lost', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 1, reason: '', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
    });
    it('point: reactions last 85 frames like legacy', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 1, reason: '', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0]).toEqual({ kind: 'lost', framesLeft: 85 });
      expect(faces[1]).toEqual({ kind: 'cheer', framesLeft: 85 });
    });
    it('point: loser turns sad even if a cheer is still active', () => {
      const { faces, sinks } = setup();
      faces[0] = { kind: 'cheer', framesLeft: -1 };
      handleSimEvents([{ kind: 'point', winner: 1, reason: '', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
    });
    it('point: faces are neutral again after 85 ticks, before the 100-frame point timer ends', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 1, reason: '', greedy: false, x: 0, y: 0 }], sinks);
      for (let i = 0; i < 84; i++) tickFaces(faces);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
      tickFaces(faces);
      expect(faces[0].kind).toBe('neutral');
      expect(faces[1].kind).toBe('neutral');
    });
    it('setEnd: winner cheers, loser stays lost until reset', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'setEnd', winner: 0 }], sinks);
      expect(faces[0]).toEqual({ kind: 'cheer', framesLeft: -1 });
      expect(faces[1]).toEqual({ kind: 'lost', framesLeft: -1 });
    });
    it('point then setEnd: both faces hold through the 160-frame set end (AC-3)', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 0, reason: '', greedy: false, x: 0, y: 0 }, { kind: 'setEnd', winner: 0 }], sinks);
      for (let i = 0; i < 160; i++) tickFaces(faces);
      expect(faces[0].kind).toBe('cheer');
      expect(faces[1].kind).toBe('lost');
    });
    it('gameOver: winner cheers, loser lost', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'gameOver', winner: 0, stats }], sinks);
      expect(faces[0].kind).toBe('cheer');
      expect(faces[1].kind).toBe('lost');
    });
    it.each(['serveStart', 'nextSet', 'matchRestarted'] as const)('%s resets faces', kind => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 0, reason: '', greedy: false, x: 0, y: 0 }], sinks);
      handleSimEvents([{ kind } as never], sinks);
      expect(faces.map(f => f.kind)).toEqual(['neutral', 'neutral']);
    });
  });
});
