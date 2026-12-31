import { describe, expect, it, vi } from 'vitest';
import { handleSimEvents, type EffectSinks } from '../../../src/game/effects-bridge';
import { clearZoom, createHud, showZoom, syncPendingZoom, tickHud } from '../../../src/game/hud-state';
import { loadLang, setLang, t } from '../../../src/i18n';
import { LANGS } from '@wobble/shared/languages';
import { POINT_PAUSE_TICKS } from '../../../src/sim/rules';
import type { GameMode } from '../../../src/config/rules';
import { QUIPS } from '../../../src/data/quips';
import { tickFaces, type FaceState } from '../../../src/game/faces';

/** `own`: the side of the one person on this device, null for two players or none. */
function setup(mode: GameMode = 'bot', rand = () => 0, own: 0 | 1 | null = mode === 'bot' ? 0 : null) {
  const calls: unknown[][] = [];
  const rec = (name: string) => (...a: unknown[]) => { calls.push([name, ...a]); };
  const hud = createHud();
  const faces: [FaceState, FaceState] = [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }];
  const sinks: EffectSinks = {
    hud, faces, mode: () => mode, rand, lost: winner => own !== null && own !== winner,
    hitSound: rec('hitSound'), wallSound: rec('wallSound'), netSound: rec('netSound'), pointSound: rec('pointSound'), matchEndSound: rec('matchEndSound'),
    countdownSound: rec('countdownSound'), serveSound: rec('serveSound'), jumpSound: rec('jumpSound'), landSound: rec('landSound'), sandSound: rec('sandSound'), buzz: rec('buzz'),
    spawnParticles: rec('spawnParticles'), sandSpray: rec('sandSpray'), landNear: rec('landNear'),
    blobColor: i => (i === 0 ? '#aaa' : '#bbb'), nameOf: i => (i === 0 ? 'Eins' : 'Zwei'),
    onGameOver: rec('onGameOver'), onNextSet: rec('onNextSet'),
    onMatchRestarted: rec('onMatchRestarted'), onTournamentDue: rec('onTournamentDue'),
  };
  return { calls, hud, sinks, faces };
}
const names = (calls: unknown[][]) => calls.map(c => c[0]);

describe('handleSimEvents', () => {
  it('hit smash: hitSound(smash), buzz(25), particles(12)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 0, smash: true, x: 5, y: 6 }], sinks);
    expect(names(calls)).toEqual(['hitSound', 'buzz', 'spawnParticles']);
    expect(calls[0]).toEqual(['hitSound', 0, true]);
    expect(calls[1]).toEqual(['buzz', 25]);
    expect(calls[2]).toEqual(['spawnParticles', 5, 6, '#aaa', 12]);
  });
  it('hit smash by idx 1 names the hitting side', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 1, smash: true, x: 0, y: 0 }], sinks);
    expect(calls[0]).toEqual(['hitSound', 1, true]);
  });
  it('hit non-smash: hitSound(soft), buzz(12), particles(6)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'hit', idx: 0, smash: false, x: 1, y: 2 }], sinks);
    expect(calls).toEqual([['hitSound', 0, false], ['buzz', 12], ['spawnParticles', 1, 2, '#aaa', 6]]);
  });
  it('point: pointSound, buzz, particles, scoreFx, quip from the bot list, reason', () => {
    const { calls, hud, sinks } = setup('bot', () => 0.99);
    handleSimEvents([{ kind: 'point', winner: 1, reason: 'ground', greedy: true, x: 3, y: 4 }], sinks);
    expect(names(calls)).toEqual(['sandSound', 'pointSound', 'buzz', 'spawnParticles']);
    expect(calls[2]).toEqual(['buzz', 40]);
    expect(calls[3]).toEqual(['spawnParticles', 3, 4, '#fff', 14]);
    expect(hud.scoreFx).toEqual({ idx: 1, t: 22 });
    expect(hud.zoomFx).toEqual({ text: QUIPS.botGreedy[Math.floor(0.99 * QUIPS.botGreedy.length)], color: '#bbb', t: 0 });
    expect(hud.reason).toBe('Ball auf deiner Seite');
    expect(hud.reasonTimer).toBe(110);
  });
  it('point ending a set or the game plays matchEndSound, never pointSound too', () => {
    for (const ends of ['set', 'game'] as const) {
      const { calls, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 0, reason: 'ground', greedy: false, ends, x: 0, y: 0 }], sinks);
      expect(names(calls).filter(n => n === 'pointSound' || n === 'matchEndSound')).toEqual(['matchEndSound']);
    }
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'point', winner: 0, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
    expect(names(calls).filter(n => n === 'pointSound' || n === 'matchEndSound')).toEqual(['pointSound']);
  });
  it('the point and end sounds learn who won, and what ended (#2878)', () => {
    const { calls, sinks } = setup();
    const point = { kind: 'point', winner: 1, reason: 'touches', greedy: false, x: 0, y: 0 } as const;
    handleSimEvents([point, { ...point, ends: 'set' }, { ...point, winner: 0, ends: 'game' }], sinks);
    expect(calls.filter(c => /Sound$/.test(c[0] as string))).toEqual([['pointSound', 1], ['matchEndSound', 1, 'set'], ['matchEndSound', 0, 'game']]);
  });
  it('jump and landing name the side, once per event (#2877)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'jump', idx: 1, x: 3 }, { kind: 'land', idx: 0, x: 4 }], sinks);
    expect(calls.filter(c => /Sound$/.test(c[0] as string))).toEqual([['jumpSound', 1], ['landSound', 0]]);
  });
  it('the ball lands in the sand only on a ground point, not after too many touches (#2877)', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'point', winner: 0, reason: 'touches', greedy: false, x: 0, y: 0 }], sinks);
    expect(names(calls)).not.toContain('sandSound');
    handleSimEvents([{ kind: 'point', winner: 0, reason: 'ground', greedy: false, ends: 'game', x: 0, y: 0 }], sinks);
    expect(names(calls).filter(n => n === 'sandSound')).toHaveLength(1);
  });
  it('point list depends on mode and greedy', () => {
    const pick = (mode: GameMode, winner: 0 | 1, greedy: boolean) => {
      const { hud, sinks } = setup(mode, () => 0);
      handleSimEvents([{ kind: 'point', winner, reason: 'ground', greedy, x: 0, y: 0 }], sinks);
      return hud.zoomFx?.text;
    };
    expect(pick('2p', 0, true)).toBe(QUIPS.gift2p[0]);
    expect(pick('2p', 1, false)).toBe(QUIPS.player[0]);
    expect(pick('bot', 0, true)).toBe(QUIPS.playerGift[0]);
    expect(pick('bot', 0, false)).toBe(QUIPS.player[0]);
    expect(pick('bot', 1, false)).toBe(QUIPS.bot[0]);
  });
  describe('callout of an online point (#2887)', () => {
    const point = { kind: 'point', winner: 0, reason: 'touches', greedy: true, x: 0, y: 0 } as const;
    /** Every text the callout can take, in list order. */
    const callouts = (own: 0 | 1, winner: 0 | 1, greedy: boolean): (string | undefined)[] => Array.from({ length: 40 }, (_, i) => {
      const { hud, sinks } = setup('online', () => i / 40, own);
      handleSimEvents([{ ...point, winner, greedy }], sinks);
      return hud.zoomFx?.text;
    }).filter((text, i, all) => text !== all[i - 1]);
    for (const own of [0, 1] as const) {
      const other = own === 0 ? 1 : 0;
      it(`side ${own} reads a cheer for a won point and a losing text for a lost one`, () => {
        expect(callouts(own, own, false)).toEqual(QUIPS.player);
        expect(callouts(own, other, false)).toEqual(QUIPS.bot);
      });
      it(`side ${own} reads thanks for a gift and the touch limit for its own fault`, () => {
        expect(callouts(own, own, true)).toEqual(QUIPS.gift2p);
        expect(callouts(own, other, true)).toEqual(QUIPS.botGreedy);
      });
    }
    it('2976 asks for the touch limit of the side that played too often', () => {
      const asked: number[] = [];
      for (const winner of [0, 1] as const) {
        const { sinks } = setup('bot', () => 0, 0);
        handleSimEvents([{ ...point, winner }], { ...sinks, maxTouches: side => { asked.push(side); return 3; } });
      }
      expect(asked).toEqual([1, 0]);
    });
    it('3158 names the active limit of the side that played too often', () => {
      const { hud, sinks } = setup('2p', () => 0, null);
      handleSimEvents([{ ...point, winner: 0 }], { ...sinks, maxTouches: side => side === 1 ? 2 : 5 });
      expect(hud.reason).toContain('2');
      handleSimEvents([{ ...point, winner: 1 }], { ...sinks, maxTouches: side => side === 1 ? 2 : 5 });
      expect(hud.reason).toContain('5');
    });
    it.each(['online', 'bot', '2p'] as const)('%s: a touch limit other than 3 leaves out the texts that name it, with one draw per callout', async mode => {
      const texts = (own: 0 | 1 | null, winner: 0 | 1, limit: number): (string | undefined)[] => [...new Set(Array.from({ length: 40 }, (_, i) => {
        const rand = vi.fn(() => i / 40), { hud, sinks } = setup(mode, rand, own);
        handleSimEvents([{ ...point, winner }], { ...sinks, maxTouches: () => limit });
        expect(rand).toHaveBeenCalledOnce();
        return hud.zoomFx?.text;
      }))];
      for (const lang of LANGS) {
        await loadLang(lang); setLang(lang);
        const gift = mode === 'bot' ? QUIPS.playerGift : QUIPS.gift2p, noFour = mode === 'bot' ? gift : gift.slice(0, 3);
        expect(texts(0, 0, 3), lang).toEqual(gift); expect(texts(0, 0, 5), lang).toEqual(noFour);
        if (mode === '2p') continue;   // two people on one device: nobody reads a losing text
        expect(texts(0, 1, 3), lang).toEqual(QUIPS.botGreedy);
        expect(texts(0, 1, 5), lang).toEqual([0, 1, 3].map(i => QUIPS.botGreedy[i]));
        expect(QUIPS.botGreedy[4], lang).toMatch(/3/);
      }
      setLang('de');
    });
    it('both sides see the winner\'s colour and the same reason', () => {
      for (const winner of [0, 1] as const) {
        const [host, guest] = ([0, 1] as const).map(own => {
          const { hud, sinks } = setup('online', () => 0, own);
          handleSimEvents([{ ...point, winner }], sinks);
          return hud;
        });
        expect([host.zoomFx?.color, guest.zoomFx?.color]).toEqual(Array(2).fill(winner === 0 ? '#aaa' : '#bbb'));
        expect(host.reason).toContain(winner === 0 ? 'Zwei' : 'Eins'); expect(guest.reason).toBe(host.reason);
      }
    });
    it('no text of a match between people names a bot, in any language', async () => {
      for (const lang of LANGS) {
        await loadLang(lang); setLang(lang);
        for (const list of [QUIPS.player, QUIPS.gift2p, QUIPS.bot, QUIPS.botGreedy]) expect(list.join(' '), lang).not.toMatch(/\bBO[TC]/i);
      }
      setLang('de');
    });
  });
  it('setEnd writes a held zoom and clears the reason', () => {
    const { hud, sinks } = setup();
    hud.reason = 'x'; hud.reasonTimer = 5;
    handleSimEvents([{ kind: 'setEnd', winner: 1, setNumber: 2 }], sinks);
    expect(hud.zoomFx).toEqual({ text: 'ZWEI\nGEWINNT SATZ 2', color: '#bbb', t: 0, hold: true, setAnnouncement: { name: 'ZWEI', setNumber: 2 } });
    expect(hud.reason).toBe(''); expect(hud.reasonTimer).toBe(0);
  });
  it('gameOver forwards the winner', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'gameOver', winner: 0 }], sinks);
    expect(calls).toEqual([['onGameOver', 0]]);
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
    expect(calls).toEqual([['countdownSound', 2]]);
    handleSimEvents([{ kind: 'serveStart' }], sinks);
    expect(hud.zoomFx?.text).toBe("LOS GEHT'S!");
    expect(calls[1]).toEqual(['serveSound']);
  });
  describe('match point announcement (#2527)', () => {
    const point = { kind: 'point', winner: 0, reason: 'ground', greedy: false, x: 1, y: 2 } as const;
    /** HUD ticks from the point to MATCHPOINT: half of the point pause. */
    const SHOWN = 50;
    it('shows the reason first, then MATCHPOINT in the second half of the point pause, never both (#2685)', () => {
      const { hud, sinks } = setup();
      sinks.matchPoint = () => true;
      handleSimEvents([point], sinks);
      expect(hud.zoomFx?.text).not.toBe(t('hud.matchPoint'));
      expect(hud.reason).not.toBe('');
      for (let i = 1; i < SHOWN; i++) tickHud(hud);
      expect(hud.zoomFx?.text ?? null).not.toBe(t('hud.matchPoint'));
      expect(hud.reasonTimer).toBe(1);
      tickHud(hud);
      expect(hud.zoomFx).toMatchObject({ text: t('hud.matchPoint'), t: 0 });
      expect(hud.reasonTimer).toBe(0);
      for (let i = SHOWN; i < POINT_PAUSE_TICKS; i++) tickHud(hud);
      expect(hud.zoomFx).toBeNull();
    });
    it('keeps the full reason time on a point without a match point', () => {
      const { hud, sinks } = setup();
      sinks.matchPoint = () => false;
      handleSimEvents([point], sinks);
      expect(hud.reasonTimer).toBe(110);
      for (let i = 0; i < 102; i++) tickHud(hud);
      expect(hud.zoomFx).not.toBeNull();
    });
    it('each time the condition holds: a second match point announces again', () => {
      const { hud, sinks } = setup();
      sinks.matchPoint = () => true;
      for (let n = 0; n < 2; n++) {
        handleSimEvents([point], sinks);
        for (let i = 0; i < SHOWN; i++) tickHud(hud);
        expect(hud.zoomFx?.text).toBe(t('hud.matchPoint'));
      }
    });
    it('no announcement without a match point, or on a point that ends the set or the game', () => {
      for (const [mp, ends] of [[false, undefined], [true, 'set'], [true, 'game']] as const) {
        const { hud, sinks } = setup();
        sinks.matchPoint = () => mp;
        handleSimEvents([{ ...point, ...(ends && { ends }) }], sinks);
        for (let i = 0; i < POINT_PAUSE_TICKS + 5; i++) { tickHud(hud); expect(hud.zoomFx?.text ?? null).not.toBe(t('hud.matchPoint')); }
      }
    });
    it('another zoom or a cleared zoom drops the queued announcement', () => {
      for (const drop of [(h: ReturnType<typeof createHud>) => showZoom(h, '3', '#fff'), clearZoom]) {
        const { hud, sinks } = setup();
        sinks.matchPoint = () => true;
        handleSimEvents([point], sinks);
        drop(hud);
        for (let i = 0; i < POINT_PAUSE_TICKS + 5; i++) { tickHud(hud); expect(hud.zoomFx?.text ?? null).not.toBe(t('hud.matchPoint')); }
      }
    });
    it('follows the confirmed point pause: a held sim holds the announcement', () => {
      const { hud, sinks } = setup();
      sinks.matchPoint = () => true;
      handleSimEvents([point], sinks);
      for (let i = 0; i < POINT_PAUSE_TICKS * 2; i++) { tickHud(hud); syncPendingZoom(hud, 'point', 90); }
      expect(hud.zoomFx?.text ?? null).not.toBe(t('hud.matchPoint'));
      for (let i = 0; i < 40; i++) tickHud(hud);   // 90 ticks left, the text takes the last 50
      expect(hud.zoomFx?.text).toBe(t('hud.matchPoint'));
    });
    it('takes the place of the pre-serve text when the serve starts on a match point', () => {
      const { hud, sinks } = setup();
      sinks.matchPoint = () => true;
      handleSimEvents([{ kind: 'serveStart' }], sinks);
      expect(hud.zoomFx?.text).toBe(t('hud.matchPoint'));
      sinks.matchPoint = () => false;
      handleSimEvents([{ kind: 'serveStart' }], sinks);
      expect(hud.zoomFx?.text).toBe(t('hud.serve'));
    });
  });
  it('matchRestarted and tournamentDue call their sinks', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'matchRestarted' }, { kind: 'tournamentDue' }], sinks);
    expect(names(calls)).toEqual(['onMatchRestarted', 'onTournamentDue']);
  });
  it('jump/land/wall/net', () => {
    const { calls, sinks } = setup();
    handleSimEvents([{ kind: 'jump', idx: 0, x: 7 }, { kind: 'land', idx: 1, x: 8 }, { kind: 'wall' }, { kind: 'net' }], sinks);
    expect(calls).toEqual([['jumpSound', 0], ['sandSpray', 7, 8, false], ['landSound', 1], ['sandSpray', 8, 16, true], ['landNear', 8], ['wallSound'], ['netSound']]);
  });

  describe('faces', () => {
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
      handleSimEvents([{ kind: 'point', winner: 1, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
    });
    it('point: reactions last 85 frames like legacy', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 1, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0]).toEqual({ kind: 'lost', framesLeft: 85 });
      expect(faces[1]).toEqual({ kind: 'cheer', framesLeft: 85 });
    });
    it('point: loser turns sad even if a cheer is still active', () => {
      const { faces, sinks } = setup();
      faces[0] = { kind: 'cheer', framesLeft: -1 };
      handleSimEvents([{ kind: 'point', winner: 1, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
    });
    it('point: faces are neutral again after 85 ticks, before the 100-frame point timer ends', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 1, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
      for (let i = 0; i < 84; i++) tickFaces(faces);
      expect(faces[0].kind).toBe('lost');
      expect(faces[1].kind).toBe('cheer');
      tickFaces(faces);
      expect(faces[0].kind).toBe('neutral');
      expect(faces[1].kind).toBe('neutral');
    });
    it('setEnd: winner cheers, loser stays lost until reset', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'setEnd', winner: 0, setNumber: 1 }], sinks);
      expect(faces[0]).toEqual({ kind: 'cheer', framesLeft: -1 });
      expect(faces[1]).toEqual({ kind: 'lost', framesLeft: -1 });
    });
    it('point then setEnd: both faces hold through the longest 390-frame set break (AC-3)', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 0, reason: 'ground', greedy: false, x: 0, y: 0 }, { kind: 'setEnd', winner: 0, setNumber: 1 }], sinks);
      for (let i = 0; i < 390; i++) tickFaces(faces);
      expect(faces[0].kind).toBe('cheer');
      expect(faces[1].kind).toBe('lost');
    });
    it('gameOver: winner cheers, loser lost', () => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'gameOver', winner: 0 }], sinks);
      expect(faces[0].kind).toBe('cheer');
      expect(faces[1].kind).toBe('lost');
    });
    it.each(['serveStart', 'nextSet', 'matchRestarted'] as const)('%s resets faces', kind => {
      const { faces, sinks } = setup();
      handleSimEvents([{ kind: 'point', winner: 0, reason: 'ground', greedy: false, x: 0, y: 0 }], sinks);
      handleSimEvents([{ kind } as never], sinks);
      expect(faces.map(f => f.kind)).toEqual(['neutral', 'neutral']);
    });
  });
});
