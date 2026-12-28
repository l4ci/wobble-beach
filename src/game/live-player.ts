import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import type { FramePair } from '../sim/replay';
import type { Side } from '../sim/types';
import { inputFrames, PLAIN_INPUT_BOUNDS, scanInputBody } from '../storage/input-body';
import type { ReplayDoc } from '../storage/replay-codec';
import { MatchPlayer } from './replay-player';

/** The server releases one second of play at a time, up to a quarter of a second late: this many ticks in hand at the start keep the picture moving. */
const CUSHION = 90;
/** Ticks in hand before a match that stood still goes on. */
const RESUME = 60;
/** More in hand than this plays a little faster; more than the second value (the tab was hidden) jumps. */
const LATE = 180, FAR = 300;
const LATE_RATE = 1.1;
/** Ticks one frame may compute in silence. */
const SKIP_TICKS = 3000;

export interface LivePart { from: number; n: number; body: string; /** Checksum of the state after the last tick. */ sum?: number }

/** `loading`: on the way to the present. `waiting`: nothing to play. `broken`: the state is not the one the players had. */
export type LiveStatus = 'loading' | 'playing' | 'waiting' | 'over' | 'broken';

/** A running match of two others (#2895), played from the inputs the server releases. It joins at the present and only goes forward. */
export class LivePlayer extends MatchPlayer {
  readonly live = true;
  status: LiveStatus = 'loading';
  private frames: FramePair[] = [];
  private sums = new Map<number, number>();
  private finished = false;

  /** `to`: how far the log goes that follows at once. */
  constructor(doc: ReplayDoc, private readonly to: number) { super(); this.begin(doc, doc); }
  get length(): number { return this.frames.length; }
  /** Speed of play against the clock. */
  get rate(): number { return this.length - this.tick > LATE ? LATE_RATE : 1; }
  /** Null while the match runs, and for one that ended before its last point. */
  get winner(): Side | null { const { phase, sets } = this.match; return phase !== 'over' || sets[0] === sets[1] ? null : sets[0] > sets[1] ? 0 : 1; }

  /** False for a part that does not follow the one before or that nobody can play. */
  append({ from, n, body, sum }: LivePart): boolean {
    if (from !== this.length || !scanInputBody(body, n, PLAIN_INPUT_BOUNDS)) return false;
    for (const pair of inputFrames(body, n)) this.frames.push(pair);
    if (sum !== undefined) this.sums.set(this.length, sum);
    return true;
  }
  /** No part comes any more: what is here plays to its end. */
  finish(): void { this.finished = true; }
  dispose(): void { this.finished = true; this.frames.length = this.tick; this.set('over'); }

  advance(events?: (events: readonly SimEvent[]) => void, matchPoint?: () => void): void {
    if (this.status === 'over' || this.status === 'broken') return;
    const ahead = this.length - this.tick;
    if (this.status === 'loading' || ahead > FAR) { this.skip(); return; }
    if (ahead === 0) { this.set(this.finished ? 'over' : 'waiting'); return; }
    if (this.status === 'waiting' && ahead < RESUME && !this.finished) return;
    this.set('playing');
    const emitted = this.step(matchPoint);
    if (this.playing) events?.(emitted);
  }
  /** Nobody sees or hears the ticks between here and the present. */
  private skip(): void {
    const here = this.finished || this.length >= this.to, target = Math.max(this.tick, this.length - (here ? CUSHION : 0));
    for (let n = 0; n < SKIP_TICKS && this.tick < target && this.status !== 'broken'; n++) this.step();
    if (here && this.tick === target && this.status !== 'broken') this.set('playing');
  }
  private step(matchPoint?: () => void): readonly SimEvent[] {
    const events = this.runTick(matchPoint), sum = this.sums.get(this.tick);
    if (sum !== undefined) { this.sums.delete(this.tick); if (sum !== checksumMatch(this.match)) this.set('broken'); }
    return events;
  }
  private set(status: LiveStatus): void { this.status = status; this.playing = status === 'playing'; }
  protected frame(tick: number): FramePair { return this.frames[tick]!; }
}
