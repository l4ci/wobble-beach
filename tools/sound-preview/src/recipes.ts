import { ARENAS, type Arena as GameArena } from '../../../src/config/arenas';
import { createHitVoice } from '../../../src/audio/hit-voice';
import levels from './levels.json';
import type { Buses, Kit, Shot } from './kit';

export type Arena = 'off' | GameArena;
/** The size of the crowd. It does not depend on the arena: the same people come to every one. */
export type Crowd = 'small' | 'big';
export type NewSound = keyof ReturnType<typeof newSounds>;

/**
 * The new style: a real recording gives the attack, code adds the cartoon part (a small pitch bend and a rubber tone).
 * `levels.json` holds one correction in dB per moment, measured against today's sound (scripts/measure.py).
 */
export function newSounds(base: Kit, arena: Arena, size: Crowd = arena === 'stadium' ? 'big' : 'small') {
  /** The kit with one moment's measured correction on every layer. */
  const at = (moment: string): Pick<Kit, 'shot' | 'rubber'> => {
    const fix = (levels as Record<string, number>)[moment] ?? 0;
    return {
      shot: (name, t, shot: Shot = {}) => base.shot(name, t, { ...shot, gain: (shot.gain ?? 0) + fix }),
      rubber: (t, notes, length, gain) => base.rubber(t, notes, length, gain + fix),
    };
  };
  const voice = createHitVoice(base.rand);
  /** Never the same recording twice in a row. */
  const last = new Map<string, number>();
  const pick = (name: string, count: number): string => {
    const before = last.get(name), step = Math.floor(base.rand() * (count - 1));
    const next = before === undefined ? step : (before + 1 + step) % count;
    last.set(name, next);
    return `${name}-${next + 1}`;
  };
  const big = size === 'big', people = arena !== 'off';
  const crowd = (moment: string, name: string, t: number, gain: number, shot: Shot = {}): void => {
    if (people) at(moment).shot(name, t, { ...shot, gain, bus: 'crowd' });
  };
  const cheer = (t: number, gain: number, cut?: number): void => crowd(big ? 'cheerBig' : 'cheer', big ? 'cheer-big' : 'cheer-small', t, gain, { cut, rate: base.vary(0.04) });

  return {
    /** Speed drives level and pitch as in the game's hit-voice.ts, and here also the brightness and the size of the bend. */
    hit(t: number, { side = 0, smash = false, speed = 13.2 }: { side?: number; smash?: boolean; speed?: number }): void {
      const v = voice(speed), u = Math.min(1, speed / 24), pitch = v.pitch * (side ? 0.93 : 1.03), gain = 20 * Math.log10(v.gain);
      if (smash) {
        const k = at('smash');
        k.shot(pick('smash', 3), t, { gain, rate: pitch, bend: 1.18, bendTime: 0.05 });
        k.rubber(t + 0.004, [330 * pitch, 150 * pitch, 95 * pitch], 0.17, gain - 13);
        return;
      }
      const k = at('hit');
      k.shot(pick('hit', 4), t, { gain, rate: pitch, bend: 1 + 0.12 * u, bendTime: 0.04, lowpass: 1100 * 2 ** (3.4 * u) });
      k.rubber(t + 0.004, [165 * pitch, (210 + 130 * u) * pitch, 190 * pitch], 0.1 + 0.03 * u, gain - 16);
    },
    net(t: number): void {
      const k = at('net');
      k.shot(pick('net', 3), t, { rate: base.vary(0.08) });
      k.rubber(t + 0.01, [150, 118, 140, 112], 0.2, -17);
    },
    wall(t: number): void {
      const k = at('wall'), p = base.vary(0.05);
      k.shot(pick('wall', 3), t, { rate: p, bend: 0.85, bendTime: 0.05 });
      k.rubber(t + 0.004, [170 * p, 330 * p, 270 * p], 0.15, -11);
    },
    sand(t: number): void { at('sand').shot(pick('sand', 3), t, { rate: base.vary(0.06) }); },
    jump(t: number, side = 0): void {
      const k = at('jump'), p = base.vary(0.06) * (side ? 0.93 : 1.03);
      k.shot(pick('jump', 4), t, { rate: p });
      k.rubber(t + 0.01, [150 * p, 300 * p], 0.09, -17);
    },
    land(t: number, side = 0): void { at('land').shot(pick('land', 4), t, { rate: base.vary(0.07) * (side ? 0.93 : 1.03), bend: 1.1 }); },
    countdown(t: number, step = 0): void { at('countdown').shot('tick', t, { rate: step ? 1.12 : 1 }); },
    serve(t: number): void {
      const k = at('serve');
      k.shot('xylo-c6', t, { bend: 0.84, bendTime: 0.07 });
      k.shot('marimba-c5', t, { gain: -2, bend: 0.84, bendTime: 0.07 });
    },
    point(t: number): void {
      at('point').shot('whistle-short', t, { bend: 0.93, bendTime: 0.05, rate: base.vary(0.015) });
      cheer(t + 0.15, -3, 1.9);
    },
    setEnd(t: number): void {
      const k = at('setEnd');
      k.shot('whistle-short', t, { cut: 0.12 }); k.shot('whistle-long', t + 0.38);
      ([['marimba-c5', 0.75], ['marimba-c5', 0.89, 1.26], ['marimba-c5', 1.03, 1.498]] as const).forEach(([n, d, rate = 1]) => k.shot(n, t + d, { gain: -4, rate, bend: 0.94 }));
      cheer(t + 0.3, -1.5, 2.6);
    },
    matchWon(t: number): void {
      const k = at('matchWon');
      k.shot('whistle-short', t, { cut: 0.12 }); k.shot('whistle-short', t + 0.2, { cut: 0.12 }); k.shot('whistle-long', t + 0.42);
      [[0.95, 1], [1.08, 1.26], [1.21, 1.498], [1.38, 2]].forEach(([d, rate]) => { k.shot('marimba-c5', t + d!, { gain: -3, rate, bend: 0.94 }); });
      k.shot('marimba-c4', t + 1.38, { gain: -3 }); k.shot('glock-c6', t + 1.38, { gain: -10 }); k.shot('belltree', t + 1.4, { gain: -16 });
      cheer(t + 0.25, 0);
      if (people) { crowd('cheer', 'cheer-small', t + 1.1, big ? -6 : -2, { rate: 0.96 }); [0, 1, 2, 3, 4, 5].forEach(i => crowd('clap', 'clap', t + 1.6 + i * 0.28, -4, { rate: base.vary(0.05) })); }
    },
    matchLost(t: number): void {
      const k = at('matchLost');
      k.shot('whistle-short', t, { cut: 0.12 }); k.shot('whistle-short', t + 0.2, { cut: 0.12 }); k.shot('whistle-long', t + 0.42);
      [[0.95, 1.498], [1.17, 1.335], [1.39, 1.189], [1.63, 1]].forEach(([d, rate], i) => { k.shot('marimba-c4', t + d!, { gain: -2, rate, bend: i === 3 ? 1.12 : 1.03, bendTime: 0.18, lowpass: 1800 }); });
      crowd('aah', 'aah', t + 0.5, 0);
    },
    /** Before the serve at match point: the crowd holds its breath, then claps faster and faster. */
    matchPoint(t: number): void {
      crowd('ooh', 'ooh', t, 0);
      [0.5, 1, 1.45, 1.85, 2.2, 2.5].forEach((d, i) => crowd('clap', 'clap', t + d, -6 + i, { rate: base.vary(0.05) }));
    },
    levelUp(t: number): void {
      const k = at('levelUp');
      [[0, 1], [0.09, 1.26], [0.18, 1.498], [0.27, 2]].forEach(([d, rate]) => { k.shot('marimba-c5', t + d!, { rate, bend: 0.95 }); });
      k.shot('glock-c6', t + 0.27, { gain: -8 }); k.shot('belltree', t + 0.29, { gain: -15, cut: 0.5 });
    },
    gold(t: number): void {
      const k = at('gold');
      k.shot('coins-1', t, { rate: base.vary(0.05) }); k.shot('glock-c6', t + 0.03, { gain: -7, rate: 1.498, cut: 0.1 });
    },
    tap(t: number): void { at('tap').shot('tap', t, { rate: base.vary(0.04) }); },
    tab(t: number): void { at('tab').shot('tab', t, { rate: base.vary(0.03) }); },
    open(t: number): void { const k = at('open'); k.shot('cloth-1', t, { rate: 1.25, bend: 0.75, bendTime: 0.16 }); k.shot('tab', t, { gain: -5, rate: 0.75 }); },
    close(t: number): void { const k = at('close'); k.shot('cloth-2', t, { rate: 0.9, bend: 1.3, bendTime: 0.13 }); k.shot('tab', t, { gain: -5, rate: 0.6 }); },
    equip(t: number): void { const k = at('equip'); k.shot('cloth-2', t, { rate: 1.1 }); k.shot('tab', t + 0.07, { rate: 1.1, bend: 0.65, bendTime: 0.05 }); },
    purchase(t: number): void {
      const k = at('purchase');
      k.shot('coins-2', t, { gain: -3, cut: 0.25 }); k.shot('glock-c6', t + 0.05, { gain: -6, rate: 1.26, cut: 0.05 }); k.shot('glock-c6', t + 0.14, { gain: -5, rate: 1.682, cut: 0.2 });
    },
    error(t: number): void {
      const k = at('error');
      k.shot('marimba-c4', t, { rate: 0.94, bend: 1.06, bendTime: 0.09, cut: 0.06, lowpass: 1400 }); k.shot('marimba-c4', t + 0.13, { rate: 0.79, bend: 1.06, bendTime: 0.12, cut: 0.1, lowpass: 1400 });
    },
  };
}

/** Background level per arena, in dB. */
export const BEDS = Object.fromEntries(ARENAS.map(id => [id, { sample: `bed-${id}`, moment: `bed${id[0]!.toUpperCase()}${id.slice(1)}` }])) as Record<GameArena, { sample: string; moment: string }>;
export const bedGain = (moment: string): number => (levels as Record<string, number>)[moment] ?? -20;
export type { Buses };
