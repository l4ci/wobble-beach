import { isMovesRules } from '../config/moves';
import { isRunRules } from '../config/run-bonuses';
import { ARENAS, type Arena } from '../config/arenas';
import { DAYTIMES, type Daytime } from '../data/daytime';
import { SEASON_IDS, type SeasonId } from '../data/seasons';
import { isBallId, type BallId } from '../data/balls';
import { countryCode } from '../data/countries';
import { BALL_R0 } from '../config/constants';
import { DIFF } from '../config/difficulty';
import { isBotPersonality } from '../config/bot-personality';
import type { SkinRef } from '../config/types';
import type { FramePair, InputLog, PlaceFrames, ReplayHead, ReplayRules } from '../sim/replay';
import type { Side } from '../sim/types';
import { SIM_VERSION } from '../sim/version';
import { MAX_TICKS, BodyEncoder, encodeInputBody, inputFrames, scanInputBody } from './input-body';
import { TEAM_VERSION } from '../sim/tower-port';
import { CUSTOM_CHOICES, isCustomChoice, isCustomShape, isPublicId, isRetiredCustomChoice } from '@wobble/shared/protocol';

export { MAX_TICKS };

export interface ReplayFace { kind: 'neutral' | 'jump' | 'smash' | 'lost' | 'cheer'; framesLeft: number }
export interface ReplayMate { color: [string, string]; skin: SkinRef }
export interface ReplayMark { tick: number; side: Side; score: [number, number] }
export interface ReplayDoc {
  /**
   * 2 = a team match (#3000), so a build from before it refuses the document instead of playing it as one against one. Until #3338
   * such a match always had the moves: those still play, and a build from then refuses a document without them.
   */
  version: 1 | 2;
  id: string;
  createdAt: number;
  seed: number;
  initialFrame?: number;
  rules: ReplayRules;
  names: [string, string];
  /** Country code per side as shown in the match; null = guest or bot. Absent in replays recorded before #1095. */
  countries?: [string | null, string | null];
  /**
   * Public profile id per side (#2365): the name links to `#/p/<id>`; null = guest, bot or no public id. Absent in replays
   * recorded before #2365 and when neither side has one. Never an account id, profile id or e-mail.
   */
  publicIds?: [string | null, string | null];
  skins: [SkinRef, SkinRef];
  faces: [ReplayFace, ReplayFace];
  colors: [[string, string], [string, string]];
  /** Places 2 and 3 of a team match (#3000): the teammate of each side. */
  mates?: [ReplayMate, ReplayMate];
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
  /**
   * The side the local player was on (#2641): set for a new online replay. Absent for local, bot and bots-only matches and for
   * replays recorded before #2641; a replay without it shows no win or loss (never guessed), except a bot match, where the player is left.
   */
  ownSide?: Side;
  /** Bracket label at match start and zero-based position in the tournament order. */
  tournament?: { round: string; matchIndex: number };
  /** Older recordings carry only the opening sky. A fixed light has no later entries. */
  scenery?: { arena?: Arena; daytime: Daytime; later?: Daytime[]; seasons: SeasonId[] };
}
/** The `publicIds` field of a new replay: absent when neither side has a public id, so such a replay keeps the old shape. */
export const replayPublicIds = (ids: [string | null, string | null]): Pick<ReplayDoc, 'publicIds'> =>
  (ids[0] === null && ids[1] === null ? {} : { publicIds: [ids[0], ids[1]] });
/** Outcome of re-simulating a doc: `checksum` = sim changed since recording, `invalid` = fails validation. */
export type ReplayVerdict = 'ok' | 'checksum' | 'invalid';
export type ReplayMeta = Omit<ReplayDoc, 'version' | 'seed' | 'rules' | 'length' | 'body'>;

const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const natural = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const string = (v: unknown): v is string => typeof v === 'string';
const pair = (v: unknown, test: (x: unknown) => boolean): boolean => Array.isArray(v) && v.length === 2 && v.every(test);
const scores = (v: unknown): boolean => pair(v, natural);
const skin = (v: unknown): boolean => object(v) && string(v.id) && Array.isArray(v.parts) && v.parts.every(string);
/** Smallest and largest ball a match can have; a Bonus Run ball lies between them. */
const BALL_R_MIN = BALL_R0 * Math.min(...CUSTOM_CHOICES.ball), BALL_R_MAX = BALL_R0 * Math.max(...CUSTOM_CHOICES.ball);
function rules(v: unknown): boolean {
  if (!object(v) || !string(v.mode) || !['bot', '2p', 'bots', 'tournament', 'online'].includes(v.mode)
    || typeof v.turbo !== 'boolean' || ![1, 3, 5].includes(Number(v.setsMode)) || typeof v.setsMode !== 'number') return false;
  // A Bonus Run match (#2976) is not stored as a replay: a client from before it would play the frames by other rules
  if (v.run !== undefined && !isRunRules(v.run)) return false;
  if (v.moves !== undefined && !isMovesRules(v.moves)) return false;   // other numbers than the recorded ones would play another match (#3063)
  if (v.team !== undefined && !(object(v.team) && v.team.v === TEAM_VERSION && Array.isArray(v.team.bots) && v.team.bots.length === 4
    && v.team.bots.every(b => typeof b === 'boolean'))) return false;
  // The values the game offers, and the retired ones older versions recorded (#2492). A replaced choice must go on the retired list,
  // or its replays stop opening. A field from #1691 to #1698 may be absent, it plays as the default.
  if (!isCustomShape(v.custom, (n, k) => isCustomChoice(k, n) || isRetiredCustomChoice(k, n))) return false;
  return (v.simVersion === undefined || (natural(v.simVersion) && v.simVersion >= 4 && v.simVersion <= SIM_VERSION))
    && (v.level === undefined || (natural(v.level) && v.level < DIFF.length)) && (v.ballR === undefined || (finite(v.ballR) && v.ballR >= BALL_R_MIN && v.ballR <= BALL_R_MAX))
    && (v.maxTouches === undefined || isCustomChoice('touches', v.maxTouches))
    // Replays from before #1724 have no personality: they play classic
    && (v.personality === undefined || pair(v.personality, isBotPersonality));
}

/** Input tracks of a match by `rules`. */
const placesOf = (rules: ReplayRules): number => (rules.team ? 4 : 2);

/** Strict shape validation before expanding frame runs from persisted or remote input. */
export function validateReplayDoc(v: unknown, scanBody = true): v is ReplayDoc {
  if (!object(v) || (v.version !== 1 && v.version !== 2) || !string(v.id) || !v.id || !natural(v.createdAt) || !natural(v.seed) || v.seed > 0xffffffff
    || !rules(v.rules) || (v.version === 2) !== (placesOf(v.rules as unknown as ReplayRules) === 4) || !natural(v.length) || !natural(v.finalChecksum) || v.finalChecksum > 0xffffffff
    || !natural(v.ballStyle) || !string(v.build) || !pair(v.names, string) || !scores(v.score) || !scores(v.sets)
    || !pair(v.colors, c => pair(c, string))
    || !pair(v.skins, skin)
    || (v.mates !== undefined && !(v.version === 2 && pair(v.mates, m => object(m) && pair(m.color, string) && skin(m.skin))))
    || !pair(v.faces, f => object(f) && string(f.kind) && ['neutral', 'jump', 'smash', 'lost', 'cheer'].includes(f.kind)
      && finite(f.framesLeft) && Number.isSafeInteger(f.framesLeft) && f.framesLeft >= -1)
    || !string(v.body) || !Array.isArray(v.marks) || v.length > MAX_TICKS) return false;
  if (v.tournament !== undefined && (!object(v.tournament) || !string(v.tournament.round) || !v.tournament.round || !natural(v.tournament.matchIndex))) return false;
  if (v.scenery !== undefined && (!object(v.scenery) || !DAYTIMES.includes(v.scenery.daytime as Daytime)
    || (v.scenery.arena !== undefined && !ARENAS.includes(v.scenery.arena as Arena))
    || (v.scenery.later !== undefined && (!Array.isArray(v.scenery.later) || v.scenery.later.length > 4 || !v.scenery.later.every(d => DAYTIMES.includes(d as Daytime))))
    || !Array.isArray(v.scenery.seasons) || v.scenery.seasons.length > SEASON_IDS.length || !v.scenery.seasons.every(s => SEASON_IDS.includes(s as SeasonId)))) return false;
  if (v.countries !== undefined && !pair(v.countries, c => c === null || (string(c) && c !== '' && countryCode(c, '') === c))) return false;
  if (v.publicIds !== undefined && !pair(v.publicIds, id => id === null || isPublicId(id))) return false;
  if (v.ballBySide !== undefined && !pair(v.ballBySide, isBallId)) return false;
  if (v.ownSide !== undefined && v.ownSide !== 0 && v.ownSide !== 1) return false;
  if (v.initialFrame !== undefined && !natural(v.initialFrame)) return false;
  if (scanBody && !scanInputBody(v.body as string, v.length as number, undefined, placesOf(v.rules as unknown as ReplayRules))) return false;
  let previousTick = 0;
  for (const m of v.marks) {
    if (!object(m) || !natural(m.tick) || m.tick < previousTick || m.tick > v.length
      || (m.side !== 0 && m.side !== 1) || !scores(m.score)) return false;
    previousTick = m.tick;
  }
  return true;
}

/** Exact up to the sampling grid in `sim/input-grid.ts`; a value off the grid is refused, never rounded. */
export function encodeReplay(log: InputLog<PlaceFrames>, meta: ReplayMeta, encoder?: BodyEncoder): ReplayDoc {
  // An encoder that the caller keeps writes the body it produced itself: the scan that checks a foreign body is left out.
  const doc: ReplayDoc = { ...structuredClone(meta), version: log.rules.team ? 2 : 1, seed: log.seed,
    ...(log.initialFrame === undefined ? {} : { initialFrame: log.initialFrame }), rules: { ...structuredClone(log.rules), simVersion: log.rules.simVersion ?? SIM_VERSION }, length: log.frames.length, body: encoder ? encoder.encode(log.frames) : encodeInputBody(log.frames) };
  if (!validateReplayDoc(doc, !encoder)) throw new Error('Invalid replay data');
  return doc;
}

/** Checks `doc` and reads its frames one by one: for a caller that plays a long match in pieces. Ask for `PlaceFrames` where `doc` can be a team match (#3000). */
export function readReplay<F extends PlaceFrames = FramePair>(doc: ReplayDoc): { head: ReplayHead; frames: Generator<F> } {
  if (!validateReplayDoc(doc)) throw new Error('Invalid replay data');
  // Documents written before #1889 have no sim version and used the version-4 countdown.
  return { head: { seed: doc.seed, ...(doc.initialFrame === undefined ? {} : { initialFrame: doc.initialFrame }), rules: { ...structuredClone(doc.rules), simVersion: doc.rules.simVersion ?? 4 } },
    frames: inputFrames(doc.body, doc.length, placesOf(doc.rules)) as Generator<F> };
}

/** `readReplay` with all frames at once. */
export function decodeReplay<F extends PlaceFrames = FramePair>(doc: ReplayDoc): InputLog<F> {
  const { head, frames } = readReplay<F>(doc);
  return { ...head, frames: [...frames] };
}
