import { shot, type Shot, type Stage } from './recorded';
import { recording, type RecordingName } from './recordings';

/** What a match end means for the people at this device: the last set decided it, or only a set ended. */
export type End = 'set' | 'won' | 'lost';
type Moment = 'countdown' | 'serve' | 'point' | End;

/** One correction per moment in dB, approved by ear (#2875). */
const LEVEL: Record<Moment, number> = { countdown: -22.8, serve: -26.8, point: -7.7, set: -14.1, won: -13.8, lost: -13.8 };

/** The recordings a moment needs; while one of them is missing, the whole moment plays its synthetic sound. */
export const MATCH_RECORDINGS: Record<Moment, readonly RecordingName[]> = {
  countdown: ['tick'], serve: ['xylo-c6', 'marimba-c5'], point: ['whistle-short'],
  set: ['whistle-short', 'whistle-long', 'marimba-c5'],
  won: ['whistle-short', 'whistle-long', 'marimba-c5', 'marimba-c4', 'glock-c6', 'belltree'],
  lost: ['whistle-short', 'whistle-long', 'marimba-c4'],
};

/** Countdown, serve and whistles (#2878), as in the approved preview. Call one only when its `MATCH_RECORDINGS` are loaded. */
export function createMatchSounds(rand: () => number = () => Math.random()) {
  /** Plays the parts of one moment, each `delay` seconds after its start. */
  const parts = (moment: Moment, stage: Stage) => (name: RecordingName, delay: number, { gain = 0, ...rest }: Shot = {}): void => {
    shot({ ...stage, at: stage.at + delay }, recording(name)![0]!, { gain: gain + LEVEL[moment], ...rest });
  };
  return {
    /** `n` is the number on screen: the last one sounds higher. */
    countdown(stage: Stage, n: number): void { parts('countdown', stage)('tick', 0, { rate: n === 1 ? 1.12 : 1 }); },
    serve(stage: Stage): void {
      const play = parts('serve', stage);
      play('xylo-c6', 0, { bend: 0.84, bendTime: 0.07 });
      play('marimba-c5', 0, { gain: -2, bend: 0.84, bendTime: 0.07 });
    },
    point(stage: Stage): void {
      parts('point', stage)('whistle-short', 0, { bend: 0.93, bendTime: 0.05, rate: 1 + (rand() * 2 - 1) * 0.015 });
    },
    /** Two whistles and three notes. */
    set(stage: Stage): void {
      const play = parts('set', stage);
      play('whistle-short', 0, { cut: 0.12 }); play('whistle-long', 0.38);
      for (const [delay, rate] of [[0.75, 1], [0.89, 1.26], [1.03, 1.498]] as const) play('marimba-c5', delay, { gain: -4, rate, bend: 0.94 });
    },
    /** Three whistles and a rising tune. */
    won(stage: Stage): void {
      const play = parts('won', stage);
      play('whistle-short', 0, { cut: 0.12 }); play('whistle-short', 0.2, { cut: 0.12 }); play('whistle-long', 0.42);
      for (const [delay, rate] of [[0.95, 1], [1.08, 1.26], [1.21, 1.498], [1.38, 2]] as const) play('marimba-c5', delay, { gain: -3, rate, bend: 0.94 });
      play('marimba-c4', 1.38, { gain: -3 }); play('glock-c6', 1.38, { gain: -10 }); play('belltree', 1.4, { gain: -16 });
    },
    /** Three whistles and a falling tune. */
    lost(stage: Stage): void {
      const play = parts('lost', stage);
      play('whistle-short', 0, { cut: 0.12 }); play('whistle-short', 0.2, { cut: 0.12 }); play('whistle-long', 0.42);
      for (const [delay, rate, bend] of [[0.95, 1.498, 1.03], [1.17, 1.335, 1.03], [1.39, 1.189, 1.03], [1.63, 1, 1.12]] as const) play('marimba-c4', delay, { gain: -2, rate, bend, bendTime: 0.18, lowpass: 1800 });
    },
  };
}
