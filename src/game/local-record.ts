import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import { hasIntent } from '../sim/input-intent';
import type { FramePair, PlaceFrames, ReplayRules } from '../sim/replay';
import type { SeededRng } from '../sim/rng';
import type { MatchState, Phase } from '../sim/types';
import { ReplayRecorder, type ReplayDoc, type ReplayStartMeta } from './replay-recorder';

/** The open server ticket of a signed-in match (#1346): its id and the inputs of every tick that ran the sim, one per player on the court (#3327: two or four). */
export interface TicketLog { id: string; frames: PlaceFrames[] }
/** What a finished ticketed match uploads. */
export type TicketEnd = TicketLog & { checksum: number };

const copyFrames = (inputs: PlaceFrames, places: number): PlaceFrames => inputs.slice(0, places).map(f => ({ ...f })) as unknown as PlaceFrames;

/** Recording is optional: a failed replay must never interrupt the match or its awards. */
const replayFailed = (error: unknown): void => console.warn('Replay recording failed', error);

/**
 * The record of one local match, which must change as one: its random source, the replay capture, the ticket log and the inputs seen.
 * A new match makes a new record (`start` or `resume`), each stepped tick feeds it, and `finish` or `abandon` takes out what it holds.
 */
export class LocalRecord {
  private recorder: ReplayRecorder | null = null;

  private constructor(
    /** `session.inputSeen`: latched here, read by the settlement of the match, which comes after the record is finished or abandoned. */
    private readonly seen: [boolean, boolean],
    private source: SeededRng | null,
    private log: TicketLog | null,
  ) {}

  static start(seen: [boolean, boolean], rng: SeededRng, ticketId: string | null): LocalRecord {
    return new LocalRecord(seen, rng, ticketId === null ? null : { id: ticketId, frames: [] });
  }

  /** Takes a stored match up again (#2407): `rng` and `frames` are those of the rebuilt match; `doc` null: this host records no replays. */
  static resume(seen: [boolean, boolean], rng: SeededRng, doc: ReplayDoc | null, ticketId: string | null, frames: readonly FramePair[]): LocalRecord {
    for (const i of [0, 1] as const) seen[i] = frames.some(f => hasIntent(f[i]));
    const record = new LocalRecord(seen, rng, ticketId === null ? null : { id: ticketId, frames: frames.map(f => copyFrames(f, 2)) });
    record.recorder = doc && ReplayRecorder.resume(doc, rng);
    return record;
  }

  /** The random source of the match; null once the match was given up. */
  get rng(): SeededRng | null { return this.source; }
  get ticket(): TicketLog | null { return this.log; }

  /** Starts the replay capture; a match that never calls it keeps no replay. */
  capture(seed: number, rules: ReplayRules, meta: () => ReplayStartMeta): void {
    try {
      const recorder = new ReplayRecorder();
      recorder.start(seed, rules, meta(), this.source!);
      this.recorder = recorder;
    } catch (error) { replayFailed(error); }
  }

  /** One tick that ran the sim. */
  feed(inputs: PlaceFrames, events: readonly SimEvent[], match: MatchState): void {
    for (const i of [0, 1] as const) if (!this.seen[i] && hasIntent(inputs[i])) this.seen[i] = true;
    try { this.recorder?.record(inputs, events, match); }
    catch (error) { this.recorder = null; replayFailed(error); }
    this.log?.frames.push(copyFrames(inputs, match.blobs.length));
  }

  /** The replay as far as played (`ReplayRecorder.snapshot`); null when nothing records. */
  snapshot(match: MatchState, asPhase: Phase): ReplayDoc | null { return this.recorder?.snapshot(match, asPhase) ?? null; }

  /** The match was played out: hands the ticket log to `upload` and the replay to `save`, once. The random source stays for the ticks after. */
  finish(match: MatchState, upload?: (end: TicketEnd) => void, save?: (doc: ReplayDoc) => void): void {
    const log = this.log, recorder = this.recorder;
    this.log = null; this.recorder = null;
    if (log) upload?.({ ...log, checksum: checksumMatch(match) >>> 0 });
    if (recorder) try { const doc = recorder.finish(match); save?.(doc); }
    catch (error) { replayFailed(error); }
  }

  /** Given up (#2410): a match that was not played out has no replay. Returns the ticket log up to here. */
  abandon(): TicketLog | null {
    const log = this.log;
    this.log = null; this.recorder = null; this.source = null;
    return log;
  }
}
