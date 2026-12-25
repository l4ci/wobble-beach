import type { Kit } from './kit';
import { newSounds, type Arena, type Crowd } from './recipes';
import { playToday, today } from './today';

export interface SceneEvent { at: number; kind: string; side?: number; smash?: boolean; speed?: number; step?: number }
export interface Moment {
  id: string; group: 'Ball' | 'Player' | 'Match' | 'Crowd' | 'Rewards' | 'Menu';
  label: string;
  /** What the new sound is made of, in short words. */
  made: string;
  event: SceneEvent;
  /** The game has no sound here today. */
  silent?: true;
  /** A synthetic layer lies under the recording. */
  synthetic?: true;
}
const m = (id: string, group: Moment['group'], label: string, made: string, event: Omit<SceneEvent, 'at'>, extra: Partial<Moment> = {}): Moment => ({ id, group, label, made, event: { at: 0, ...event }, ...extra });

export const MOMENTS: Moment[] = [
  m('hitSoft', 'Ball', 'Soft hit', 'Slap, hand drum, dull thud. 4 variations.', { kind: 'hit', speed: 4 }, { synthetic: true }),
  m('hitNormal', 'Ball', 'Normal hit', 'The same recordings, brighter with speed.', { kind: 'hit', speed: 13.2 }, { synthetic: true }),
  m('hitHard', 'Ball', 'Hard hit', 'The same recordings at full speed.', { kind: 'hit', speed: 24 }, { synthetic: true }),
  m('smash', 'Ball', 'Smash', 'Flat hand clap, tom drum, punch. 3 variations.', { kind: 'hit', smash: true, speed: 20 }, { synthetic: true }),
  m('net', 'Ball', 'Net', 'Cloth, soft thud, shaker. 3 variations.', { kind: 'net' }, { synthetic: true }),
  m('wall', 'Ball', 'Wall', 'Plank, light knock, conga. 3 variations.', { kind: 'wall' }, { synthetic: true }),
  m('sand', 'Ball', 'Ball in the sand', 'Heavy thud, steps in snow, shaker. 3 variations.', { kind: 'sand' }, { silent: true }),
  m('jump', 'Player', 'Jump', 'Step in grass, cloth. 4 variations.', { kind: 'jump' }, { silent: true, synthetic: true }),
  m('land', 'Player', 'Landing', 'Soft thud, step in snow. 4 variations.', { kind: 'land' }, { silent: true }),
  m('countdown', 'Match', 'Countdown', 'Woodblock and marimba.', { kind: 'countdown' }),
  m('serve', 'Match', 'Serve', 'Xylophone and marimba with a bend up.', { kind: 'serve' }),
  m('point', 'Match', 'Point', 'A real ball whistle. The crowd cheers.', { kind: 'point' }),
  m('setEnd', 'Match', 'Set end', 'Two whistles, three marimba notes.', { kind: 'setEnd' }),
  m('matchWon', 'Match', 'Match won', 'Three whistles, a rising tune, a long cheer.', { kind: 'matchWon' }),
  m('matchLost', 'Match', 'Match lost', 'Three whistles, a falling tune, a sigh.', { kind: 'matchLost' }),
  m('crowdRise', 'Crowd', 'Match point', 'The crowd goes “ooh”, then claps faster.', { kind: 'matchPoint' }, { silent: true }),
  m('levelUp', 'Rewards', 'Level-up', 'Marimba run, glockenspiel, bell tree.', { kind: 'levelUp' }),
  m('gold', 'Rewards', 'Gold', 'Coins and a glockenspiel note.', { kind: 'gold' }),
  m('tap', 'Menu', 'Button', 'A soft click and a woodblock.', { kind: 'tap' }),
  m('tab', 'Menu', 'Tab', 'A small drop sound.', { kind: 'tab' }),
  m('open', 'Menu', 'Panel opens', 'Cloth with a bend up.', { kind: 'open' }),
  m('close', 'Menu', 'Panel closes', 'Cloth with a bend down.', { kind: 'close' }),
  m('equip', 'Menu', 'Wear an item', 'Cloth and a pop.', { kind: 'equip' }),
  m('purchase', 'Menu', 'Purchase', 'Coins and two glockenspiel notes.', { kind: 'purchase' }),
  m('error', 'Menu', 'Error', 'Two low marimba notes.', { kind: 'error' }),
];

/** Plays events on today's sounds; an event without a sound today stays silent. */
export function scheduleToday(ctx: BaseAudioContext, out: AudioNode, events: readonly SceneEvent[], start: number): void {
  const play: Record<string, (e: SceneEvent) => void> = {
    hit: e => today.hitSound(e.side === 1 ? 1 : 0, !!e.smash, e.speed), net: () => today.netSound(), wall: () => today.wallSound(),
    countdown: () => today.countdownSound(), serve: () => today.serveSound(), point: () => today.pointSound(),
    setEnd: () => today.matchEndSound(), matchWon: () => today.matchEndSound(), matchLost: () => today.matchEndSound(),
    levelUp: () => today.reward('levelUp'), gold: () => today.reward('gold'),
    tap: () => today.ui('tap'), tab: () => today.ui('tab'), open: () => today.ui('open'), close: () => today.ui('close'),
    equip: () => today.ui('equip'), purchase: () => today.ui('purchase'), error: () => today.ui('error'),
  };
  for (const e of events) { const fn = play[e.kind]; if (fn) playToday(ctx, out, start + e.at, () => fn(e)); }
}

/** Plays the same events on the new sounds. */
export function scheduleNew(kit: Kit, arena: Arena, events: readonly SceneEvent[], start: number, crowd?: Crowd): void {
  const s = newSounds(kit, arena, crowd);
  for (const e of events) {
    const t = start + e.at;
    switch (e.kind) {
      case 'hit': s.hit(t, e); break;
      case 'jump': s.jump(t, e.side); break;
      case 'land': s.land(t, e.side); break;
      case 'countdown': s.countdown(t, e.step); break;
      default: s[e.kind as 'point'](t);
    }
  }
}
