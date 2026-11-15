import { DAYTIMES, type Daytime } from '../data/daytime';
import { SEASON_IDS, type SeasonId } from '../data/seasons';
import { isBallId, type BallId } from '../data/balls';
import { axisUnits, dragUnits, AXIS_STEPS, DRAG_STEP } from '../sim/input-grid';
import { FLAGS_MAX, flagsOf, fromFlags } from '../sim/input-frame';
import { countryCode } from '../data/countries';
import type { SkinRef } from '../config/types';
import type { InputLog, ReplayRules } from '../sim/replay';
import type { InputFrame, Side } from '../sim/types';

export interface ReplayFace { kind: 'neutral' | 'jump' | 'smash' | 'lost' | 'cheer'; framesLeft: number }
export interface ReplayMark { tick: number; side: Side; score: [number, number] }
export interface ReplayDoc {
  version: 1;
  id: string;
  createdAt: number;
  seed: number;
  initialFrame?: number;
  rules: ReplayRules;
  names: [string, string];
  /** Country code per side as shown in the match; null = guest or bot. Absent in replays recorded before #1095. */
  countries?: [string | null, string | null];
  skins: [SkinRef, SkinRef];
  faces: [ReplayFace, ReplayFace];
  colors: [[string, string], [string, string]];
  /** Legacy singleton remains readable; current recordings resolve by displayed server. */
  ballStyle: number;
  ballBySide?: [BallId, BallId];
  build: string;
  length: number;
  /** Delta/run-length text, see `encodeBody`. */
  body: string;
  marks: ReplayMark[];
  finalChecksum: number;
  score: [number, number];
  sets: [number, number];
  /** Bracket label at match start and zero-based position in the tournament order. */
  tournament?: { round: string; matchIndex: number };
  /** The sky an online match showed (the host's); local replays keep the local sky and omit it. The scenery seed derives from `seed`. */
  scenery?: { daytime: Daytime; seasons: SeasonId[] };
}
/** Outcome of re-simulating a doc: `checksum` = sim changed since recording, `invalid` = fails validation. */
export type ReplayVerdict = 'ok' | 'checksum' | 'invalid';
export type ReplayMeta = Omit<ReplayDoc, 'version' | 'seed' | 'rules' | 'length' | 'body'>;

const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const natural = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const string = (v: unknown): v is string => typeof v === 'string';
const pair = (v: unknown, test: (x: unknown) => boolean): boolean => Array.isArray(v) && v.length === 2 && v.every(test);
const scores = (v: unknown): boolean => pair(v, natural);
function rules(v: unknown): boolean {
  if (!object(v) || !['bot', '2p', 'bots', 'tournament', 'online'].includes(String(v.mode))
    || typeof v.turbo !== 'boolean' || ![1, 3, 5].includes(Number(v.setsMode)) || typeof v.setsMode !== 'number') return false;
  const c = v.custom;
  if (!object(c) || typeof c.on !== 'boolean' || typeof c.deuce !== 'boolean') return false;
  for (const k of ['speed', 'sets', 'points', 'gravity', 'ball', 'touches']) if (!finite(c[k]) || c[k] <= 0) return false;
  return (v.level === undefined || natural(v.level)) && (v.ballR === undefined || (finite(v.ballR) && v.ballR > 0))
    && (v.maxTouches === undefined || (natural(v.maxTouches) && v.maxTouches > 0));
}

/** Strict shape validation before expanding frame runs from persisted or remote input. */
export function validateReplayDoc(v: unknown): v is ReplayDoc {
  if (!object(v) || v.version !== 1 || !string(v.id) || !v.id || !natural(v.createdAt) || !natural(v.seed) || v.seed > 0xffffffff
    || !rules(v.rules) || !natural(v.length) || !natural(v.finalChecksum) || v.finalChecksum > 0xffffffff
    || !natural(v.ballStyle) || !string(v.build) || !pair(v.names, string) || !scores(v.score) || !scores(v.sets)
    || !pair(v.colors, c => pair(c, string))
    || !pair(v.skins, s => object(s) && string(s.id) && Array.isArray(s.parts) && s.parts.every(string))
    || !pair(v.faces, f => object(f) && ['neutral', 'jump', 'smash', 'lost', 'cheer'].includes(String(f.kind))
      && finite(f.framesLeft) && Number.isSafeInteger(f.framesLeft) && f.framesLeft >= -1)
    || !string(v.body) || !Array.isArray(v.marks) || v.length > MAX_TICKS) return false;
  if (v.tournament !== undefined && (!object(v.tournament) || !string(v.tournament.round) || !v.tournament.round || !natural(v.tournament.matchIndex))) return false;
  if (v.scenery !== undefined && (!object(v.scenery) || !DAYTIMES.includes(v.scenery.daytime as Daytime)
    || !Array.isArray(v.scenery.seasons) || v.scenery.seasons.length > SEASON_IDS.length || !v.scenery.seasons.every(s => SEASON_IDS.includes(s as SeasonId)))) return false;
  if (v.countries !== undefined && !pair(v.countries, c => c === null || (string(c) && c !== '' && countryCode(c, '') === c))) return false;
  if (v.ballBySide !== undefined && !pair(v.ballBySide, isBallId)) return false;
  if (v.initialFrame !== undefined && !natural(v.initialFrame)) return false;
  if (!scanBody(v.body as string, v.length as number)) return false;
  let previousTick = 0;
  for (const m of v.marks) {
    if (!object(m) || !natural(m.tick) || m.tick < previousTick || m.tick > v.length
      || (m.side !== 0 && m.side !== 1) || !scores(m.score)) return false;
    previousTick = m.tick;
  }
  return true;
}

/**
 * Tick budget per replay: 3 hours at 60 Hz (3*3600*60 = 648,000). The rules set no cap on a rally, and deuce is on
 * by default (margin 2), so a set has no point cap either and no exact longest match exists. A typical match is about
 * 36,000 ticks and the worst capped rule set about 185,000, so this leaves wide headroom for deuce runs and long
 * rallies. It is a budget, not a proof. It bounds the decoded memory and the simulation time of a stored or shared replay.
 */
export const MAX_TICKS = 648_000;
const MAX_UNITS = 1 << 24;

/**
 * Body grammar: records joined by `,`; a record is one tick (`=` when nothing changed) with an optional
 * `*N` repeat. A tick holds the changes of side 0, then optionally `/` and the changes of side 1.
 * Fields (lowercase base-36 numbers, deltas to the previous tick): `F` flag bits (left 1, right 2, jump 4,
 * jumpPressed 8), `A` axis in 1/1024, `D` dragX in whole px, `N` dragX released.
 * Equal consecutive records repeat their deltas, so a hold and a steady ramp both collapse.
 */
interface Track { flags: number; axis: number; drag: number | null }
const FIELD = /([FAD])(-?[0-9a-z]+)|(N)/gy;
const fresh = (): [Track, Track] => [{ flags: 0, axis: 0, drag: null }, { flags: 0, axis: 0, drag: null }];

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

function encodeBody(frames: InputLog['frames']): string {
  const state = fresh(), tokens: string[] = [];
  let last = '', count = 0;
  const flush = (): void => { if (count) tokens.push(count > 1 ? `${last}*${count}` : last); };
  for (const pair of frames) {
    const a = diff(state[0], pair[0]), b = diff(state[1], pair[1]);
    const record = b ? `${a}/${b}` : a || '=';
    if (record === last && count) count++; else { flush(); last = record; count = 1; }
  }
  flush();
  return tokens.join(',');
}

/** Visits each distinct record once with its repeat count; returns the tick total, or -1 for a malformed body. */
function walkBody(body: string, limit: number, visit: (sides: string[], count: number) => boolean): number {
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
    if (record === '' || parts.length > 2) return -1;
    const sides = [parts[0] ?? '', parts[1] ?? ''];
    if (!visit(sides, count)) return -1;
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

/** Structural check without expanding; drift bounds guard every run, so a repeated delta cannot leave the grid. */
function scanBody(body: string, length: number): boolean {
  const state = fresh();
  return walkBody(body, length, (sides, count) => {
    for (let i = 0; i < 2; i++) {
      const c = parseSide(sides[i]!), s = state[i]!;
      if (!c) return false;
      if (c.flags !== undefined) s.flags = c.flags;
      if (c.release) s.drag = null;
      s.axis += (c.axis ?? 0) * count; if (Math.abs(s.axis) > MAX_UNITS) return false;
      if (c.drag !== undefined) { s.drag = (s.drag ?? 0) + c.drag * count; if (Math.abs(s.drag) > MAX_UNITS) return false; }
    }
    return true;
  }) === length;
}

/** Exact up to the sampling grid in `sim/input-grid.ts`; a value off the grid is refused, never rounded. */
export function encodeReplay(log: InputLog, meta: ReplayMeta): ReplayDoc {
  const doc: ReplayDoc = { ...structuredClone(meta), version: 1, seed: log.seed,
    ...(log.initialFrame === undefined ? {} : { initialFrame: log.initialFrame }), rules: structuredClone(log.rules), length: log.frames.length, body: encodeBody(log.frames) };
  if (!validateReplayDoc(doc)) throw new Error('Invalid replay data');
  return doc;
}

export function decodeReplay(doc: ReplayDoc): InputLog {
  if (!validateReplayDoc(doc)) throw new Error('Invalid replay data');
  const state = fresh(), frames: [InputFrame, InputFrame][] = [];
  walkBody(doc.body, doc.length, (sides, count) => {
    const changes = sides.map(parseSide);
    // A repeated record repeats its deltas, so apply it tick by tick.
    for (let n = 0; n < count; n++) {
      const pair = [0, 1].map(i => {
        const c = changes[i]!, s = state[i]!;
        if (c.flags !== undefined) s.flags = c.flags;
        if (c.release) s.drag = null;
        s.axis += c.axis ?? 0;
        if (c.drag !== undefined) s.drag = (s.drag ?? 0) + c.drag;
        return fromFlags(s.flags, s.axis / AXIS_STEPS, s.drag === null ? null : s.drag * DRAG_STEP);
      }) as [InputFrame, InputFrame];
      frames.push(pair);
    }
    return true;
  });
  return { seed: doc.seed, ...(doc.initialFrame === undefined ? {} : { initialFrame: doc.initialFrame }), rules: structuredClone(doc.rules), frames };
}
