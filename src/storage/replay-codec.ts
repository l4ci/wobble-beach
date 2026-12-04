import { DAYTIMES, type Daytime } from '../data/daytime';
import { SEASON_IDS, type SeasonId } from '../data/seasons';
import { isBallId, type BallId } from '../data/balls';
import { countryCode } from '../data/countries';
import { isBotPersonality } from '../config/bot-personality';
import type { SkinRef } from '../config/types';
import type { InputLog, ReplayRules } from '../sim/replay';
import type { Side } from '../sim/types';
import { SIM_VERSION } from '../sim/version';
import { MAX_TICKS, encodeInputBody, inputFrames, scanInputBody } from './input-body';

export { MAX_TICKS };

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
  /** Delta/run-length text, see `encodeInputBody`. */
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
  if (!object(v) || !string(v.mode) || !['bot', '2p', 'bots', 'tournament', 'online'].includes(v.mode)
    || typeof v.turbo !== 'boolean' || ![1, 3, 5].includes(Number(v.setsMode)) || typeof v.setsMode !== 'number') return false;
  const c = v.custom;
  if (!object(c) || typeof c.on !== 'boolean' || typeof c.deuce !== 'boolean') return false;
  for (const k of ['speed', 'sets', 'points', 'gravity', 'ball', 'touches']) if (!finite(c[k]) || c[k] <= 0) return false;
  // Replays from before #1691 to #1693 lack these three; they play as the default
  for (const k of ['net', 'bounce', 'blob']) if (c[k] !== undefined && (!finite(c[k]) || c[k] <= 0)) return false;
  // and from before #1694 to #1696 these
  // and from before #1697 and #1698 these
  for (const k of ['golden', 'catchup', 'speedup']) if (c[k] !== undefined && typeof c[k] !== 'boolean') return false;
  if (c.time !== undefined && (!finite(c.time) || c.time < 0)) return false;
  if (c.jump !== undefined && (!finite(c.jump) || c.jump <= 0)) return false;
  return (v.simVersion === undefined || (natural(v.simVersion) && v.simVersion >= 4 && v.simVersion <= SIM_VERSION))
    && (v.level === undefined || natural(v.level)) && (v.ballR === undefined || (finite(v.ballR) && v.ballR > 0))
    && (v.maxTouches === undefined || (natural(v.maxTouches) && v.maxTouches > 0))
    // Replays from before #1724 have no personality: they play classic
    && (v.personality === undefined || pair(v.personality, isBotPersonality));
}

/** Strict shape validation before expanding frame runs from persisted or remote input. */
export function validateReplayDoc(v: unknown): v is ReplayDoc {
  if (!object(v) || v.version !== 1 || !string(v.id) || !v.id || !natural(v.createdAt) || !natural(v.seed) || v.seed > 0xffffffff
    || !rules(v.rules) || !natural(v.length) || !natural(v.finalChecksum) || v.finalChecksum > 0xffffffff
    || !natural(v.ballStyle) || !string(v.build) || !pair(v.names, string) || !scores(v.score) || !scores(v.sets)
    || !pair(v.colors, c => pair(c, string))
    || !pair(v.skins, s => object(s) && string(s.id) && Array.isArray(s.parts) && s.parts.every(string))
    || !pair(v.faces, f => object(f) && string(f.kind) && ['neutral', 'jump', 'smash', 'lost', 'cheer'].includes(f.kind)
      && finite(f.framesLeft) && Number.isSafeInteger(f.framesLeft) && f.framesLeft >= -1)
    || !string(v.body) || !Array.isArray(v.marks) || v.length > MAX_TICKS) return false;
  if (v.tournament !== undefined && (!object(v.tournament) || !string(v.tournament.round) || !v.tournament.round || !natural(v.tournament.matchIndex))) return false;
  if (v.scenery !== undefined && (!object(v.scenery) || !DAYTIMES.includes(v.scenery.daytime as Daytime)
    || !Array.isArray(v.scenery.seasons) || v.scenery.seasons.length > SEASON_IDS.length || !v.scenery.seasons.every(s => SEASON_IDS.includes(s as SeasonId)))) return false;
  if (v.countries !== undefined && !pair(v.countries, c => c === null || (string(c) && c !== '' && countryCode(c, '') === c))) return false;
  if (v.ballBySide !== undefined && !pair(v.ballBySide, isBallId)) return false;
  if (v.initialFrame !== undefined && !natural(v.initialFrame)) return false;
  if (!scanInputBody(v.body as string, v.length as number)) return false;
  let previousTick = 0;
  for (const m of v.marks) {
    if (!object(m) || !natural(m.tick) || m.tick < previousTick || m.tick > v.length
      || (m.side !== 0 && m.side !== 1) || !scores(m.score)) return false;
    previousTick = m.tick;
  }
  return true;
}

/** Exact up to the sampling grid in `sim/input-grid.ts`; a value off the grid is refused, never rounded. */
export function encodeReplay(log: InputLog, meta: ReplayMeta): ReplayDoc {
  const doc: ReplayDoc = { ...structuredClone(meta), version: 1, seed: log.seed,
    ...(log.initialFrame === undefined ? {} : { initialFrame: log.initialFrame }), rules: { ...structuredClone(log.rules), simVersion: log.rules.simVersion ?? SIM_VERSION }, length: log.frames.length, body: encodeInputBody(log.frames) };
  if (!validateReplayDoc(doc)) throw new Error('Invalid replay data');
  return doc;
}

export function decodeReplay(doc: ReplayDoc): InputLog {
  if (!validateReplayDoc(doc)) throw new Error('Invalid replay data');
  // Documents written before #1889 have no sim version and used the version-4 countdown.
  return { seed: doc.seed, ...(doc.initialFrame === undefined ? {} : { initialFrame: doc.initialFrame }), rules: { ...structuredClone(doc.rules), simVersion: doc.rules.simVersion ?? 4 }, frames: [...inputFrames(doc.body, doc.length)] };
}
