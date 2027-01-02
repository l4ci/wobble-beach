import { axisUnits, dragUnits, AXIS_STEPS, DRAG_STEP } from '../sim/input-grid';
import { DRAG_LIMIT, FLAGS_MAX, flagsOf, fromFlags } from '../sim/input-frame';
import type { FramePair, InputLog, PlaceFrames } from '../sim/replay';
import type { InputFrame } from '../sim/types';

/**
 * Tick budget per replay: 3 hours at 60 Hz (3*3600*60 = 648,000). The rules set no cap on a rally, and deuce is on
 * by default (margin 2), so a set has no point cap either and no exact longest match exists. A typical match is about
 * 36,000 ticks and the worst capped rule set about 185,000, so this leaves wide headroom for deuce runs and long
 * rallies. It is a budget, not a proof. It bounds the decoded memory and the simulation time of a stored or shared replay.
 */
export const MAX_TICKS = 648_000;
const MAX_UNITS = 1 << 24;

/** Largest |grid units| per analog field a scan accepts. */
/** `flags`: the highest flag bits; absent, all of them. */
export interface InputBounds { axis: number; drag: number; flags?: number }
/** Stored and shared replays: the wide grid every replay already written uses. Unchanged, because replays ship to players. */
export const STORED_INPUT_BOUNDS: InputBounds = { axis: MAX_UNITS, drag: MAX_UNITS };
/** What a current build samples (`isFrame`, `input/sample.ts`): axis within -1..1, dragX a whole-pixel position within ±10,000 px. */
export const LIVE_INPUT_BOUNDS: InputBounds = { axis: AXIS_STEPS, drag: DRAG_LIMIT };
/** The same in a match without the moves of the playtest (#2982): no crouch and no dive. */
export const PLAIN_INPUT_BOUNDS: InputBounds = { ...LIVE_INPUT_BOUNDS, flags: 15 };

/**
 * Body grammar: records joined by `,`; a record is one tick (`=` when nothing changed) with an optional
 * `*N` repeat. A tick holds the changes of side 0, then optionally `/` and the changes of side 1.
 * A team match (#3000) has up to four such parts, one per place; empty ones at the end are left out.
 * Fields (lowercase base-36 numbers, deltas to the previous tick): `F` flag bits (left 1, right 2, jump 4,
 * jumpPressed 8), `A` axis in 1/1024, `D` dragX in whole px, `N` dragX released.
 * Equal consecutive records repeat their deltas, so a hold and a steady ramp both collapse.
 */
interface Track { flags: number; axis: number; drag: number | null }
const FIELD = /([FAD])(-?[0-9a-z]+)|(N)/gy;
const fresh = (places: number): Track[] => Array.from({ length: places }, () => ({ flags: 0, axis: 0, drag: null }));

function diff(prev: Track, f: InputFrame): string {
  const flags = flagsOf(f), axis = axisUnits(f.axis);
  if (axis / AXIS_STEPS !== f.axis || !Number.isSafeInteger(axis) || Math.abs(axis) > MAX_UNITS) throw new Error('Replay axis is not on the input grid');
  let out = '';
  if (flags !== prev.flags) out += `F${flags.toString(36)}`;
  if (axis !== prev.axis) out += `A${(axis - prev.axis).toString(36)}`;
  if (f.dragX === null) { if (prev.drag !== null) out += 'N'; } else {
    const drag = dragUnits(f.dragX);
    if (drag * DRAG_STEP !== f.dragX || !Number.isSafeInteger(drag) || Math.abs(drag) > MAX_UNITS) throw new Error('Replay dragX is not on the input grid');
    if (prev.drag === null || drag !== prev.drag) out += `D${(drag - (prev.drag ?? 0)).toString(36)}`;
  }
  prev.flags = flags; prev.axis = axis; prev.drag = f.dragX === null ? null : dragUnits(f.dragX);
  return out;
}

/**
 * Encodes a log that only grows: each call takes up at the tick the last one stopped, so a recorder that writes its log at every
 * point end pays for the new ticks, not for the whole match (#2407). Hand it the same array, appended to; a shorter or other log needs a new encoder.
 */
export class BodyEncoder {
  private state = fresh(4);
  private head = '';
  private last = '';
  private count = 0;
  private done = 0;
  private flush(): void {
    if (!this.count) return;
    this.head += `${this.head ? ',' : ''}${this.count > 1 ? `${this.last}*${this.count}` : this.last}`;
  }
  encode(frames: InputLog<PlaceFrames>['frames']): string {
    for (; this.done < frames.length; this.done++) {
      const record = frames[this.done]!.map((f, p) => diff(this.state[p]!, f)).join('/').replace(/\/+$/, '') || '=';
      if (record === this.last && this.count) this.count++; else { this.flush(); this.last = record; this.count = 1; }
    }
    // The run in progress is part of the text but may still grow: it is not folded into `head` yet.
    if (!this.count) return this.head;
    return `${this.head}${this.head ? ',' : ''}${this.count > 1 ? `${this.last}*${this.count}` : this.last}`;
  }
}

export const encodeInputBody = (frames: InputLog<PlaceFrames>['frames']): string => new BodyEncoder().encode(frames);

/** Visits each distinct record once with its repeat count; returns the tick total, or -1 for a malformed body. */
function walkBody(body: string, limit: number, places: number, visit: (sides: string[], count: number) => boolean): number {
  if (body === '') return 0;
  let ticks = 0;
  for (const token of body.split(',')) {
    const star = token.indexOf('*'), record = star < 0 ? token : token.slice(0, star);
    const countText = star < 0 ? '1' : token.slice(star + 1);
    if (!/^[1-9][0-9]{0,8}$/.test(countText)) return -1;
    const count = Number(countText);
    ticks += count;
    if (ticks > limit) return -1;
    const parts = record === '=' ? [] : record.split('/');
    if (record === '' || parts.length > places) return -1;
    if (!visit(parts, count)) return -1;
  }
  return ticks;
}

function parseSide(text: string): { flags?: number; axis?: number; drag?: number; release?: boolean } | null {
  const out: { flags?: number; axis?: number; drag?: number; release?: boolean } = {};
  FIELD.lastIndex = 0;
  let at = 0;
  while (at < text.length) {
    FIELD.lastIndex = at;
    const m = FIELD.exec(text);
    if (!m) return null;
    at = FIELD.lastIndex;
    if (m[3]) { if (out.release || out.drag !== undefined) return null; out.release = true; continue; }
    const n = parseInt(m[2]!, 36);
    if (!Number.isSafeInteger(n) || m[2] === '-0') return null;
    if (m[1] === 'F') { if (out.flags !== undefined || n < 0 || n > FLAGS_MAX) return null; out.flags = n; }
    else if (m[1] === 'A') { if (out.axis !== undefined) return null; out.axis = n; }
    else { if (out.drag !== undefined || out.release) return null; out.drag = n; }
  }
  return out;
}

/**
 * Structural check without expanding; drift bounds guard every run, so a repeated delta cannot leave `bounds`. A run adds
 * its delta linearly, so checking the value after each run bounds every frame inside it too. Cost: one pass over the body text.
 * `silent`: places that may hold no input at all (the bots of a team match, #3327).
 */
export function scanInputBody(body: string, length: number, bounds: InputBounds = STORED_INPUT_BOUNDS, places = 2, silent?: readonly boolean[]): boolean {
  const state = fresh(places);
  return walkBody(body, length, places, (sides, count) => {
    for (let i = 0; i < places; i++) {
      if (sides[i] && silent?.[i]) return false;
      const c = parseSide(sides[i] ?? ''), s = state[i]!;
      if (!c) return false;
      if (c.flags !== undefined) s.flags = c.flags;
      if (s.flags > (bounds.flags ?? FLAGS_MAX)) return false;
      if (c.release) s.drag = null;
      s.axis += (c.axis ?? 0) * count; if (Math.abs(s.axis) > bounds.axis) return false;
      if (c.drag !== undefined) { s.drag = (s.drag ?? 0) + c.drag * count; if (Math.abs(s.drag) > bounds.drag) return false; }
    }
    return true;
  }) === length;
}

/** Lazily decodes `body` into its `length` ticks of `places` inputs each, one tick at a time and in constant memory. Callers scan the body first, so a throw is a guard. */
export function inputFrames(body: string, length: number): Generator<FramePair>;
export function inputFrames(body: string, length: number, places: number): Generator<PlaceFrames>;
export function* inputFrames(body: string, length: number, places = 2): Generator<PlaceFrames> {
  const invalid = (): never => { throw new Error('Invalid input body'); };
  if (body === '') { if (length !== 0) invalid(); return; }
  const state = fresh(places);
  let ticks = 0;
  for (const token of body.split(',')) {
    const star = token.indexOf('*'), record = star < 0 ? token : token.slice(0, star);
    const countText = star < 0 ? '1' : token.slice(star + 1);
    if (!/^[1-9][0-9]{0,8}$/.test(countText)) invalid();
    const count = Number(countText);
    ticks += count;
    if (ticks > length) invalid();
    const parts = record === '=' ? [] : record.split('/');
    if (record === '' || parts.length > places) invalid();
    const changes = state.map((_, i) => parseSide(parts[i] ?? ''));
    if (changes.includes(null)) invalid();
    // A repeated record repeats its deltas, so apply it tick by tick.
    for (let n = 0; n < count; n++) {
      yield state.map((s, i) => {
        const c = changes[i]!;
        if (c.flags !== undefined) s.flags = c.flags;
        if (c.release) s.drag = null;
        s.axis += c.axis ?? 0;
        if (c.drag !== undefined) s.drag = (s.drag ?? 0) + c.drag;
        return fromFlags(s.flags, s.axis / AXIS_STEPS, s.drag === null ? null : s.drag * DRAG_STEP);
      }) as [InputFrame, InputFrame];
    }
  }
  if (ticks !== length) invalid();
}
