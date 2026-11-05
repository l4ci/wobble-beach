import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import type { ReplayRules } from '../sim/replay';
import type { Rng, SeededRng } from '../sim/rng';
import type { InputFrame, MatchState } from '../sim/types';
import { encodeReplay, type ReplayDoc, type ReplayMeta } from '../storage/replay-codec';

export type ReplayStartMeta = Omit<ReplayMeta, 'marks' | 'finalChecksum' | 'score' | 'sets'>;

/** Captures only simulation ticks; clocks, ids and cosmetic entropy belong to the host. */
export class ReplayRecorder {
  private frames: [InputFrame, InputFrame][] = [];
  private marks: ReplayDoc['marks'] = [];
  private seed = 0;
  private rules: ReplayRules | null = null;
  private meta: ReplayStartMeta | null = null;
  private rng: SeededRng | null = null;

  start(seed: number, rules: ReplayRules, meta: ReplayStartMeta, rng: Rng): void {
    if (!('state' in rng) || typeof rng.state !== 'function' || !('seek' in rng) || typeof rng.seek !== 'function' || rng.state() !== (seed | 0)) {
      throw new Error('Replay recording requires a fresh seeded rng');
    }
    this.seed = seed; this.rules = structuredClone(rules); this.meta = structuredClone(meta);
    this.rng = rng as SeededRng; this.frames = []; this.marks = [];
  }

  record(frames: readonly [InputFrame, InputFrame], events: readonly SimEvent[], match: MatchState): void {
    if (!this.rng || !this.rules) throw new Error('Replay recording has not started');
    this.frames.push([{ ...frames[0] }, { ...frames[1] }]);
    for (const event of events) if (event.kind === 'point') {
      this.marks.push({ tick: this.frames.length, side: event.winner, score: [...match.score] });
    }
  }

  finish(match: MatchState): ReplayDoc {
    if (!this.rules || !this.meta || !this.rng || match.phase !== 'over') throw new Error('Replay requires a finished seeded match');
    const doc = encodeReplay({ seed: this.seed, rules: this.rules, initialFrame: this.meta.initialFrame ?? 0, frames: this.frames }, {
      ...this.meta, marks: this.marks, finalChecksum: checksumMatch(match), score: [...match.score], sets: [...match.sets],
    });
    this.rng = null;
    return doc;
  }
}

export type { ReplayDoc } from '../storage/replay-codec';
