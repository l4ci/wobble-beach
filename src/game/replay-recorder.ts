import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import type { PlaceFrames, ReplayRules } from '../sim/replay';
import type { Rng, SeededRng } from '../sim/rng';
import type { MatchState, Phase } from '../sim/types';
import { BodyEncoder } from '../storage/input-body';
import { decodeReplay, encodeReplay, type ReplayDoc, type ReplayMeta } from '../storage/replay-codec';

export type ReplayStartMeta = Omit<ReplayMeta, 'marks' | 'finalChecksum' | 'score' | 'sets'>;

const copyFrames = (f: PlaceFrames): PlaceFrames => f.map(i => ({ ...i })) as unknown as PlaceFrames;

/** Captures only simulation ticks; clocks, ids and cosmetic entropy belong to the host. */
export class ReplayRecorder {
  private frames: PlaceFrames[] = [];
  private marks: ReplayDoc['marks'] = [];
  private seed = 0;
  private rules: ReplayRules | null = null;
  private meta: ReplayStartMeta | null = null;
  private rng: SeededRng | null = null;
  /** Encodes the log for the snapshots of an open match, tick by tick as it grows. */
  private encoder = new BodyEncoder();

  start(seed: number, rules: ReplayRules, meta: ReplayStartMeta, rng: Rng): void {
    if (!('state' in rng) || typeof rng.state !== 'function' || !('seek' in rng) || typeof rng.seek !== 'function' || rng.state() !== (seed | 0)) {
      throw new Error('Replay recording requires a fresh seeded rng');
    }
    this.seed = seed; this.rules = structuredClone(rules); this.meta = structuredClone(meta);
    this.rng = rng as SeededRng; this.frames = []; this.marks = []; this.encoder = new BodyEncoder();
  }

  record(frames: PlaceFrames, events: readonly SimEvent[], match: MatchState): void {
    if (!this.rng || !this.rules) throw new Error('Replay recording has not started');
    this.frames.push(copyFrames(frames));
    for (const event of events) if (event.kind === 'point') {
      this.marks.push({ tick: this.frames.length, side: event.winner, score: [...match.score] });
    }
  }

  /**
   * The replay of the match as far as it went: a valid document whose checksum, score and sets are those of the state now. A
   * paused match passes the phase it holds the pause from (`asPhase`): the pause is no tick and no part of the replayed state (#2407).
   */
  snapshot(match: MatchState, asPhase: Phase = match.phase): ReplayDoc {
    if (!this.rules || !this.meta || !this.rng) throw new Error('Replay recording has not started');
    const held = match.phase; match.phase = asPhase;
    try {
      return encodeReplay({ seed: this.seed, rules: this.rules, initialFrame: this.meta.initialFrame ?? 0, frames: this.frames }, {
        // A fixed-step clock can hand out a fraction; a stored document keeps whole milliseconds.
        ...this.meta, createdAt: Math.trunc(this.meta.createdAt), marks: this.marks, finalChecksum: checksumMatch(match), score: [...match.score], sets: [...match.sets],
      }, this.encoder);
    } finally { match.phase = held; }
  }

  /** Takes a recording up again where `doc` stopped (a continued match, #2407): `rng` is the random source at that tick. */
  static resume(doc: ReplayDoc, rng: SeededRng): ReplayRecorder {
    const log = decodeReplay<PlaceFrames>(doc), r = new ReplayRecorder();
    const { version: _v, seed: _s, rules: _r, length: _l, body: _b, marks, finalChecksum: _c, score: _sc, sets: _se, ...meta } = doc;
    r.seed = doc.seed; r.rules = log.rules; r.meta = structuredClone(meta);
    r.rng = rng; r.frames = log.frames.map(copyFrames); r.marks = structuredClone(marks);
    return r;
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
