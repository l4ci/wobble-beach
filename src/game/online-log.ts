import { matchArena } from '../config/arenas';
import { DEFAULT_BALL, isBallId, legacyBallIndex, type BallId } from '../data/balls';
import { setDaytimes, type Daytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import { checksumMatch } from '../sim/checksum';
import { configFromRules, type FramePair, type InputLog, type PlaceFrames } from '../sim/replay';
import { toSeats } from '../net/seats';
import { courtSide, type TeamOnline } from '../config/team';
import { t } from '../i18n';
import { onlineTeamMatch, replayMatesOf, teamName } from './team-match';
import { newMatchState, restartMatch, stepMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import type { Cosmetics } from '../net/protocol';
import { COLORS } from '../data/colors';
import { isLive, matchReplayRules } from './match-rules';
import { onlineColors } from './online-match';
import { ReplayRecorder } from './replay-recorder';
import { countryCode } from '../data/countries';
import { encodeReplay, replayPublicIds, type ReplayDoc } from '../storage/replay-codec';
import type { WatchHead } from '@wobble/shared/protocol';
import type { ReplayRules } from '../sim/replay';
import type { MatchState, Side } from '../sim/types';
import type { AppState, OnlineEnd } from './state';

/** The file an online match leaves: an `InputLog` that `replayMatch` plays bit for bit, plus where it came from and how it ended. */
export interface OnlineLog extends InputLog<PlaceFrames> {
  format: 'wobble-input-log';
  /** 1: no sky fields (logs from before the shared scenery); 2: `daytime` and `seasons` are the host's sky. */
  v: 1 | 2;
  /** Build id of both sides (the handshake refuses two builds). */
  build: string;
  /** The host's opening light and the seasons for the match (v2). */
  daytime?: Daytime;
  seasons?: SeasonId[];
  /** The side of the device that wrote the file; the frames hold both sides either way. */
  side: Side;
  ballBySide: [BallId, BallId];
  delay: number;
  names: [string, string];
  cosmetics: [Cosmetics, Cosmetics];
  end: {
    reason: OnlineEnd;
    score: MatchState['score'];
    sets: MatchState['sets'];
    setScores: MatchState['setScores'];
    /** First checkpoint tick the sides disagreed on; null when they never did. */
    desyncAt: number | null;
    /** `checksumMatch` of the state after the last logged frame: what `replayMatch(log)` must reach. */
    checksum: number;
  };
}

/** The seed of the match both devices play, or null before it runs. */
export const onlineSeed = (app: AppState): number | null => (isLive(app.session.online.phase) && app.session.online.lockstep ? app.session.online.seed >>> 0 : null);
/** The inputs as the simulation took them: of both people, or of the four places of a team match (#3000). */
const framesOf = (pairs: FramePair[], team: TeamOnline | undefined): PlaceFrames[] => team ? pairs.map(toSeats(team.seats)) : pairs;

/**
 * The log of the online match that just ended, or null (no match, one still running, or left). It is built on demand
 * from the lockstep, which keeps both sides' frames anyway, so a rematch's new `startOnline` replaces it with its own.
 * Only the ticks that ran `stepMatch` are in it: the frozen ticks after the decision would make a replay run on.
 */
export function onlineMatchLog(app: AppState): OnlineLog | null {
  const s = app.session, o = s.online, m = s.match;
  if (o.phase !== 'ended' || o.endReason === null || !o.lockstep || !o.runner) return null;
  return {
    format: 'wobble-input-log', v: 2,
    seed: o.seed,
    rules: matchReplayRules(s),   // the handshake rules, as the live match played them
    frames: framesOf(o.lockstep.framesThrough(o.runner.stepped), o.rules.team?.online),
    build: o.build, daytime: o.daytime, seasons: [...o.seasons], side: o.side, ballBySide: o.team ? [...s.ballBySide] : [o.cosmetics[0].ball, o.cosmetics[1].ball], delay: o.delay,
    names: [o.cosmetics[0].name, o.cosmetics[1].name],
    cosmetics: structuredClone(o.cosmetics),
    end: {
      reason: o.endReason,
      score: [...m.score], sets: [...m.sets], setScores: m.setScores.map(p => [...p] as [number, number]),
      desyncAt: o.lockstep.desyncAt,
      checksum: checksumMatch(m),
    },
  };
}

/**
 * The log with the other side's public id kept only when it is `confirmed` (#2370): the hello id is that side's own claim, and only
 * an id the server confirmed for the other seat's account may link its name in a replay. The own side's id is this device's own.
 */
export function withPeerPublicId(log: OnlineLog, confirmed: string | null): OnlineLog {
  const peer = log.side === 0 ? 1 : 0, claim = log.cosmetics[peer].publicId;
  if (claim === undefined || claim === confirmed) return log;
  const cosmetics: OnlineLog['cosmetics'] = [{ ...log.cosmetics[0] }, { ...log.cosmetics[1] }];
  delete cosmetics[peer].publicId;
  return { ...log, cosmetics };
}

/** Convert only a normally settled duel; rebuild point marks from the confirmed input stream. */
export function replayFromOnlineLog(log: OnlineLog, meta = { id: `online-${log.build}-${log.seed}-${log.end.checksum}`, createdAt: 0 }): ReplayDoc | null {
  if (log.end.reason !== 'over') return null;
  const own = onlineColors(log.cosmetics), team = log.rules.team ? onlineTeamMatch(log.rules.team, own, log.cosmetics, t('menu.setup.bot')) : null, looks = team?.looks;
  const colors = (looks ? [looks[0].color, looks[1].color] as const : own).map(c => [...COLORS[c]]) as [[string, string], [string, string]];
  const names: [string, string] = looks ? [teamName(looks, 0), teamName(looks, 1)] : log.names;
  const rng = seededRng(log.seed), cfg = configFromRules(log.rules, names);
  const match = newMatchState(colors, names), recorder = new ReplayRecorder();
  match.frame = log.initialFrame ?? 0;
  const opening = log.daytime;
  const lights = opening && setDaytimes(log.rules, log.seed, () => opening);
  recorder.start(log.seed, team ? { ...log.rules, team: { v: log.rules.team!.v, bots: team.bots } } : log.rules, { ...meta, build: log.build, names, countries: looks ? ['XX', 'XX'] : [countryCode(log.cosmetics[0].country, 'XX'), countryCode(log.cosmetics[1].country, 'XX')],
    ownSide: courtSide(log), initialFrame: match.frame, skins: (looks ? [looks[0], looks[1]] : log.cosmetics).map(c => c.skin) as ReplayDoc['skins'], ...(looks ? replayMatesOf(looks) : {}),
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors, ballStyle: legacyBallIndex(log.ballBySide[0]), ballBySide: [...log.ballBySide],
    ...(lights && log.seasons ? { scenery: {
      arena: matchArena(log.rules.custom, log.seed), daytime: lights[0]!, seasons: [...log.seasons],
      later: lights.slice(1),
    } } : {}),
    ...(looks ? {} : replayPublicIds([log.cosmetics[0].publicId ?? null, log.cosmetics[1].publicId ?? null])) }, rng);   // a side of a team match is no single person
  restartMatch(match, cfg, rng);
  for (const frames of log.frames) recorder.record(frames, stepMatch(match, cfg, frames, rng), match);
  if (match.phase !== 'over' || checksumMatch(match) !== log.end.checksum) return null;
  return recorder.finish(match);
}

/** The head of a running match of others (#2895) as the document its player and the renderer read, without inputs; null when this build cannot play it. */
export function watchedMatchDoc(head: WatchHead, id: string): ReplayDoc | null {
  const [a, b] = head.looks, rules = head.rules as ReplayRules, daytime = head.daytime as Daytime;
  if (rules.mode !== 'online') return null;
  const ball = (v: string): BallId => (isBallId(v) ? v : DEFAULT_BALL);
  const colors = onlineColors([a, b]).map(c => [...COLORS[c]]) as ReplayDoc['colors'];
  try {
    const lights = setDaytimes(rules, head.seed, () => daytime);
    return encodeReplay({ seed: head.seed, rules, frames: [] }, {
      id, createdAt: 0, build: '', names: [a.name, b.name], countries: [countryCode(a.country, 'XX'), countryCode(b.country, 'XX')],
      skins: [a.skin, b.skin], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors,
      ballStyle: legacyBallIndex(ball(a.ball)), ballBySide: [ball(a.ball), ball(b.ball)], marks: [], finalChecksum: 0, score: [0, 0], sets: [0, 0],
      scenery: { arena: matchArena(rules.custom, head.seed), daytime, seasons: head.seasons as SeasonId[], later: lights.slice(1) },
    });
  } catch { return null; }   // written by another player: anything can be in it
}
