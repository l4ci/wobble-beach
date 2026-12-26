import type { Side } from '../sim/types';
import type { End } from './match-sounds';
import { recorded, shot, type Shot, type Stage } from './recorded';
import { recording } from './recordings';

type CrowdRecording = 'cheer-small' | 'cheer-big' | 'clap' | 'ooh' | 'aah';
/** One correction per recording in dB, approved by ear (#2875). */
const LEVEL: Record<CrowdRecording, number> = { 'cheer-small': -22.1, 'cheer-big': -20.2, clap: -28.1, ooh: -28.1, aah: -27.4 };

type Reaction = (part: (name: CrowdRecording, delay: number, shot?: Shot) => void, vary: (amount: number) => number) => void;
type BySize = (big: boolean) => Reaction;
const cheer = (big: boolean): 'cheer-big' | 'cheer-small' => big ? 'cheer-big' : 'cheer-small';
/**
 * What the crowd does at each moment, as in the approved preview. The same people come to every arena.
 * Applause dies down slowly (#2916). After a point it starts to do so before the next serve is touched, 2.0 to 2.5 s after
 * the point; after a set and a match it first keeps its level as long as it did before. Each cheer ends before its recording does, also at the highest speed.
 */
export const CROWD_RECIPES = {
  point: big => (part, vary) => part(cheer(big), 0.15, { gain: -3, cut: 1.5, fade: 2.2, rate: vary(0.04) }),
  set: big => (part, vary) => part(cheer(big), 0.3, { gain: -1.5, cut: 2.6, fade: 2, rate: vary(0.04) }),
  won: big => (part, vary) => {
    part(cheer(big), 0.25, { ...(big ? { cut: 4.8, fade: 2.2 } : { cut: 3.1, fade: 2.1 }), rate: vary(0.04) });
    part('cheer-small', 1.1, { gain: big ? -6 : -2, cut: 3.2, fade: 2.2, rate: 0.96 });
    for (let i = 0; i < 6; i++) part('clap', 1.6 + i * 0.28, { gain: -4, rate: vary(0.05) });
  },
  lost: () => part => part('aah', 0.5),
  /** The crowd holds its breath, then claps faster and faster. */
  matchPoint: () => (part, vary) => {
    part('ooh', 0);
    [0.5, 1, 1.45, 1.85, 2.2, 2.5].forEach((delay, i) => part('clap', delay, { gain: -6 + i, rate: vary(0.05) }));
  },
} satisfies Record<End | 'point' | 'matchPoint', BySize>;
export type CrowdMoment = keyof typeof CROWD_RECIPES;
/** The recordings a reaction plays. */
function needs(moment: CrowdMoment, big: boolean): CrowdRecording[] {
  const names: CrowdRecording[] = [];
  CROWD_RECIPES[moment](big)(name => { names.push(name); }, () => 1);
  return names;
}

/** Schedules one reaction on `stage`. Call it only when its recordings are loaded. */
export function scheduleCrowd(stage: Stage, moment: CrowdMoment, big: boolean, rand: () => number): AudioBufferSourceNode[] {
  const sources: AudioBufferSourceNode[] = [];
  CROWD_RECIPES[moment](big)(
    (name, delay, { gain = 0, ...rest } = {}) => { sources.push(shot({ ...stage, at: stage.at + delay }, recording(name)![0]!, { gain: gain + LEVEL[name], ...rest })); },
    amount => 1 + (rand() * 2 - 1) * amount,
  );
  return sources;
}

/** With no big cheer on two points in a row, this chance gives one for half of the points a smash wins (measured on 120 bot matches). */
const BIG_CHANCE = 0.55;
/** Seconds: a stop is short but has no click; a new reaction takes over from the last one more softly, and the "ooh" of a match point leaves its applause time to die down (#2916). */
const STOP_FADE = 0.04, HANDOVER_FADE = 0.25, OOH_FADE = 1;

/** One reaction. `out` hands over to the next one; `gate` closes it, also while `out` still fades. */
interface Playing { ctx: BaseAudioContext; moment: CrowdMoment; out: GainNode; gate: GainNode; sources: AudioBufferSourceNode[] }
function fadeOut({ ctx, sources }: Playing, { gain }: GainNode, seconds: number): void {
  const now = ctx.currentTime;
  gain.setValueAtTime(1, now); gain.linearRampToValueAtTime(0, now + seconds);
  for (const source of sources) source.stop(now + seconds + 0.01);
}

/** The crowd of a match (#2878), on the output it shares with the arena background. `rand` is audio-local, never the match Rng. */
export function createCrowd(rand: () => number = () => Math.random()) {
  /** `leaving` is the former reaction, which may still fade under the one that plays. */
  let playing: Playing | null = null, leaving: Playing | null = null;
  let lastHit: { side: Side; smash: boolean } | null = null, lastBig = false;

  function handOver(next: CrowdMoment): void {
    if (leaving) fadeOut(leaving, leaving.gate, HANDOVER_FADE);
    if (playing) fadeOut(playing, playing.out, next === 'matchPoint' && playing.moment === 'point' ? OOH_FADE : HANDOVER_FADE);
    leaving = playing; playing = null;
  }
  function stop(): void {
    for (const reaction of [leaving, playing]) if (reaction) fadeOut(reaction, reaction.gate, STOP_FADE);
    leaving = playing = null;
  }
  /** Silent without its recordings: the game had no crowd before. */
  function react(moment: CrowdMoment, big = false): void {
    recorded(needs(moment, big), stage => {
      handOver(moment);
      const out = stage.ctx.createGain(), gate = stage.ctx.createGain();
      out.connect(gate).connect(stage.out);
      playing = { ctx: stage.ctx, moment, out, gate, sources: scheduleCrowd({ ...stage, out }, moment, big, rand) };
    }, 'ambience');
  }
  /** The big crowd cheers only for a point won by a smash, about every second time and never twice in a row. */
  function big(winner: Side): boolean {
    const smashed = lastHit?.smash === true && lastHit.side === winner;
    lastHit = null;
    return lastBig = smashed && !lastBig && !!recording('cheer-big') && rand() < BIG_CHANCE;
  }
  return {
    react,
    hit(side: Side, smash: boolean): void { lastHit = { side, smash }; },
    point(winner: Side): void { react('point', big(winner)); },
    end(winner: Side, end: End): void { react(end, big(winner)); },
    matchPoint(): void { react('matchPoint'); },
    /** Ends the reaction that plays: a pause, a hidden tab. */
    stop,
    /** Another match, or another place in a replay: nothing of the old one plays on or counts. */
    reset(): void { stop(); lastHit = null; lastBig = false; },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
/** The crowd of the match on screen; the match sinks feed it and the audio wiring stops it. */
export const crowd = createCrowd();
const sample = createCrowd();
/** A small cheer at the volume just set (#2880); a crowd of its own, because the one of the match is stopped outside a match. */
export const crowdSample = (): void => { sample.react('point'); };
