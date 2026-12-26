import { shot, type Shot, type Stage } from './recorded';
import { recording, type RecordingName } from './recordings';

/** One recording in a sound: its take (from 1), the seconds after the start, and how it plays. */
type Part = readonly [name: RecordingName, take: number, delay: number, shot?: Shot];
/** A small random step around 1, for pitch. */
type Vary = (amount: number) => number;

/** Menu, gold and level-up sounds from recordings (#2879), as in the preview approved by ear (#2875). `level` corrects a whole sound, in dB. */
const SOUNDS = {
  tap: { level: -23.4, parts: (vary: Vary): Part[] => [['tap', 1, 0, { rate: vary(0.04) }]] },
  tab: { level: -27.5, parts: (vary: Vary): Part[] => [['tab', 1, 0, { rate: vary(0.03) }]] },
  open: { level: -23.3, parts: (): Part[] => [['cloth', 1, 0, { rate: 1.25, bend: 0.75, bendTime: 0.16 }], ['tab', 1, 0, { gain: -5, rate: 0.75 }]] },
  close: { level: -27.8, parts: (): Part[] => [['cloth', 2, 0, { rate: 0.9, bend: 1.3, bendTime: 0.13 }], ['tab', 1, 0, { gain: -5, rate: 0.6 }]] },
  equip: { level: -28, parts: (): Part[] => [['cloth', 2, 0, { rate: 1.1 }], ['tab', 1, 0.07, { rate: 1.1, bend: 0.65, bendTime: 0.05 }]] },
  purchase: { level: -24.6, parts: (): Part[] => [
    ['coins', 2, 0, { gain: -3, cut: 0.25 }], ['glock-c6', 1, 0.05, { gain: -6, rate: 1.26, cut: 0.05 }], ['glock-c6', 1, 0.14, { gain: -5, rate: 1.682, cut: 0.2 }],
  ] },
  error: { level: -32.8, parts: (): Part[] => [
    ['marimba-c4', 1, 0, { rate: 0.94, bend: 1.06, bendTime: 0.09, cut: 0.06, lowpass: 1400 }], ['marimba-c4', 1, 0.13, { rate: 0.79, bend: 1.06, bendTime: 0.12, cut: 0.1, lowpass: 1400 }],
  ] },
  gold: { level: -22.5, parts: (vary: Vary): Part[] => [['coins', 1, 0, { rate: vary(0.05) }], ['glock-c6', 1, 0.03, { gain: -7, rate: 1.498, cut: 0.1 }]] },
  levelUp: { level: -30.7, parts: (): Part[] => [
    ...[1, 1.26, 1.498, 2].map((rate, i): Part => ['marimba-c5', 1, i * 0.09, { rate, bend: 0.95 }]), ['glock-c6', 1, 0.27, { gain: -8 }], ['belltree', 1, 0.29, { gain: -15, cut: 0.5 }],
  ] },
};
export type MenuSound = keyof typeof SOUNDS;

/** True when every recording of `kind` is there. */
export const menuSoundLoaded = (kind: MenuSound): boolean => SOUNDS[kind].parts(() => 1).every(([name]) => recording(name));

/** Plays the recorded sound; false while one of its recordings is missing, so the caller plays the synthetic one. */
export function playMenuSound(kind: MenuSound, stage: Stage, rand: () => number = Math.random): boolean {
  if (!menuSoundLoaded(kind)) return false;
  const { level, parts } = SOUNDS[kind];
  for (const [name, take, delay, { gain = 0, ...rest } = {}] of parts(amount => 1 + (rand() * 2 - 1) * amount)) {
    shot({ ...stage, at: stage.at + delay }, recording(name)![take - 1]!, { gain: gain + level, ...rest });
  }
  return true;
}
