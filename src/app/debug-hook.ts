import type { BallId } from '../data/balls';
import type { Quests } from './quests';
import type { ProfileService } from './profile-service';
import type { SaveRepository } from '../storage/repository';
import type { NewsText } from '../data/news';
import type { Scene } from '../render/draw';
import { BALL_STYLES, type BallStyle } from '../render/ball-styles';
import type { ChannelProfile } from '../net/channel-profile';
import type { NetStats } from '../net/diagnostics';
import type { Daytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { Gimmick, GimmickType } from '../fx/gimmicks';
import type { FaceKind } from '../game/faces';
import { showReason } from '../game/hud-state';
import { isLive } from '../game/match-rules';
import type { Session } from '../game/state';
import type { MatchStats } from '../sim/types';
import { nextMatch, recordResult } from '../tournament/run';
import type { SkinRef } from '../config/types';
import { RANKED } from '../config/match-policy';
import { setCameraTarget, type Camera } from '../game/camera';
import { view, applyCamera, type View } from '../render/view';

/** Which ball id the scene draws; the hook compares ids, not drawing objects. */
const renderedBall = (style: BallStyle): BallId | null => (Object.keys(BALL_STYLES) as BallId[]).find(id => BALL_STYLES[id] === style) ?? null;

/** Online state for tests: what both pages of a duel can compare. */
export interface OnlineDebugApi {
  /** `idle`, `waiting`, `connecting`, `found`, `failed` before the match; `playing`, `paused-local`, `paused-remote`, `reconnecting` and `ended` during and after. */
  readonly phase: string;
  readonly code: string;
  /** Ticks the runner has executed. */
  ticks(): number;
  netStats(): NetStats | null;
  setProfile(profile: ChannelProfile): void;
  setFixture(fixture: 'flight' | 'set-break' | null): void;
  world(): { server: number; ballBySide: BallId[]; renderedBall: BallId | null; frame: number; ball: { x: number; y: number }; blobs: { x: number; y: number }[]; score: number[]; confirmedScore: number[]; phase: string };
  /** Hex checksum of the checkpoint after tick `tick` (default 599), null until this side reached it. Equal on both sides. */
  checksum(tick?: number): string | null;
  /** What the other side shows: name, colour and skin id as the match renders them. */
  opponent(): { name: string; color: string; skinId: string };
  /** x of the blob on `side` in the sim (0 = host's side). */
  blobX(side: number): number;
  /** y of the blob on `side` in the sim; falls while it jumps. */
  blobY(side: number): number;
  /** Overrides the build id this page sends and expects (null = the real one): the version-mismatch check. */
  setBuild(id: string | null): void;
  /** Closes the link as if the network dropped: both sides show the reconnect window and try to find each other again. */
  dropLink(): void;
  /** After a match: saves its input log as a file (no button for players, the format prepares M02). */
  exportLog(): void;
  /** Gives this page's running match the Ranked policy (no rematch, rating rules) without a ranked pairing: both pages of a duel call it. */
  setRanked(): void;
}

export interface DebugApi {
  /** Independent snapshots of active/prepared bot cosmetics; no generation or simulation mutation. */
  botLooks(): { name: string | null; storedSkin: SkinRef | null; skin: SkinRef }[];
  /** Frozen local-only HUD fixture; never mutates an online runner. */
  setSetHistory(maxSets: number, scores: [number, number][], equalColors?: boolean): void;
  /** Decorative fixtures only; snapshots cannot mutate the live scene. */
  setGimmicks(gimmicks: Gimmick[]): void;
  gimmicks(): Gimmick[];
  sceneView(): View;
  /** Id of the reaction bubble each match side shows right now, or null. */
  reactions(): [string | null, string | null];
  /** Paint a frozen frame without stepping input, simulation or decoration. */
  paintScene(): void;
  setSceneCamera(camera: Camera): void;
  online: OnlineDebugApi;
  /** Confirmed set transition and factual announcement, never predicted state. */
  setBreak(): { phase: string; timer: number; text: string | null; age: number | null; sets: number[] };

  setFaces(k: [FaceKind, FaceKind]): void;
  setSkins(r: [SkinRef, SkinRef]): void;
  /** Plays the running tournament through to `stage = 'done'` with fixed results and large numbers; the overlay renders when next shown. */
  finishTournament(): void;
  /** Sets the score to reach game over without a long match. */
  setScore(s: [number, number]): void;
  /** Shows the point notice in the HUD (e.g. "Ball on the side of …"). */
  showReason(text: string): void;
  /** Pins the time of day (instead of a random one per set) and applies it at once; `null` removes the pin. */
  pinDaytime(d: Daytime | null): void;
  /** Pin one season; null explicitly disables the calendar for stable previews. */
  pinSeason(id: SeasonId | null): void;
  /** The seasons the scenery shows now. Attached by the match wiring. */
  seasons?(): readonly SeasonId[];
  /** Forces a gimmick (type, optional fixed x position), e.g. bat or hedgehog at night. */
  spawnGimmick(type: GimmickType, x?: number): void;
  /** News posts for the home panel specs; attached by wiring once the main menu exists (`debug.attach`). */
  addNews?(entry: { id: string; date: string; de: NewsText; en: NewsText }): void;
  /** The live game session: fixtures with no named method read and seed its fields here. */
  session(): Session;
  // Attached by wiring once the core is built (`debug.attach`): specs drive the real settlement path through these.
  /** Persists the stats of one profile through the current save repository. */
  saveStats?: SaveRepository['saveStats'];
  /** Settles a finished match for the active profile, as the match end does. */
  recordProfileGame?: ProfileService['recordProfileGame'];
  /** The quest service of the active profile. */
  quests?: Pick<Quests['quests'], 'replace' | 'activate' | 'claim'>;
}

/** What the core contributes to the hook; the members read `core` on each call, not once at install. */
export interface DebugCore {
  host: { repo: Pick<SaveRepository, 'saveStats'> };
  profiles: Pick<ProfileService, 'recordProfileGame'>;
  quests: Pick<Quests, 'replaceQuests' | 'activateQuest' | 'claimQuest'>;
}

/** The named members wiring attaches once the core is built (`debug.attach`); the hook never carries the core itself. */
export function coreDebugMembers(core: DebugCore): Pick<DebugApi, 'saveStats' | 'recordProfileGame' | 'quests'> {
  return {
    saveStats: (id, stats) => core.host.repo.saveStats(id, stats),
    recordProfileGame: (winIdx, stats) => core.profiles.recordProfileGame(winIdx, stats),
    quests: {
      replace: () => core.quests.replaceQuests(),
      activate: (...args) => core.quests.activateQuest(...args),
      claim: (...args) => core.quests.claimQuest(...args),
    },
  };
}

export function createDebugApi(
  session: Session,
  setBuild: (id: string | null) => void = () => {},
  spawnGimmick: (type: GimmickType, x?: number) => void = () => {},
  dropLink: () => void = () => {},
  exportLog: () => void = () => {},
  setProfile: (profile: ChannelProfile) => void = () => {},
  setFixture: (fixture: 'flight' | 'set-break' | null) => void = () => {},
  decor: { view: View; paint(): void; scene?(): Scene } = { view, paint() {} },
  pinSeason: (id: SeasonId | null) => void = () => {},
): DebugApi {
  const o = session.online;
  let historyColors: [string, string] | undefined;
  return {
    session: () => session,
    botLooks: () => session.botIdentities.map((b, i) => structuredClone({ name: b?.name ?? null, storedSkin: b?.skin ?? null, skin: session.skins[i] })),
    setSetHistory(maxSets, scores, equalColors = false) {
      if (session.mode !== '2p') throw new Error('Set-history fixtures require a local two-player match');
      historyColors ??= [session.match.blobs[0].color, session.match.blobs[1].color];
      session.custom = { ...session.custom, on: true, sets: maxSets };
      const m = session.match;
      m.setScores = scores.map(p => [p[0], p[1]]);
      m.sets = [scores.filter(p => p[0] > p[1]).length, scores.filter(p => p[1] > p[0]).length];
      m.score = scores.length ? [...scores[scores.length - 1]] : [0, 0];
      m.phase = Math.max(...m.sets) >= Math.floor(maxSets / 2) + 1 ? 'over' : 'serve';
      m.timer = 1000000; m.autoRestart = 1000000;
      session.hud.zoomFx = null; session.hud.scoreFx = null;
      for (const i of [0, 1] as const) m.blobs[i].color = equalColors ? '#778899' : historyColors[i];
      decor.paint();
    },
    setBreak: () => ({ phase: session.match.phase, timer: session.match.timer,
      text: session.hud.zoomFx?.setAnnouncement ? session.hud.zoomFx.text : null,
      age: session.hud.zoomFx?.setAnnouncement ? session.hud.zoomFx.t : null, sets: [...session.match.sets] }),
    setGimmicks(gimmicks) {
      session.fxState.gimmicks.splice(0, session.fxState.gimmicks.length, ...structuredClone(gimmicks));
      session.fxState.scenery.hold = true;
      decor.paint();
    },
    gimmicks: () => structuredClone(session.fxState.gimmicks),
    sceneView: () => ({ ...decor.view }),
    reactions: () => [session.reactions.bubble(0, performance.now())?.id ?? null, session.reactions.bubble(1, performance.now())?.id ?? null],
    paintScene: () => decor.paint(),
    setSceneCamera(camera) { setCameraTarget(session.camera, camera, 0); applyCamera(camera); decor.paint(); },
    online: {
      get phase() { return o.phase !== 'idle' ? o.phase : o.conn.phase; },
      get code() { return o.conn.code; },
      ticks: () => o.runner?.ticks ?? 0,
      netStats: () => o.runner?.netStats() ?? null,
      setProfile, setFixture,
      world: () => { const m = isLive(o.phase) ? o.runner?.preview ?? session.match : session.match; return { server: m.server, ballBySide: [...session.ballBySide], renderedBall: decor.scene ? renderedBall(decor.scene().ballStyle) : null, frame: m.frame, ball: { x: m.ball.x, y: m.ball.y }, blobs: m.blobs.map(b => ({ x: b.x, y: b.y })), score: [...m.score], confirmedScore: [...session.match.score], phase: m.phase }; },
      checksum: (tick = 599) => { const sum = o.checkpoints.get(tick); return sum === undefined ? null : `0x${sum.toString(16).padStart(8, '0')}`; },
      opponent: () => { const i = 1 - o.side, c = o.cosmetics[i]; return { name: c.name, color: c.color, skinId: session.skins[i].id }; },
      blobX: i => session.match.blobs[i].x,
      blobY: i => session.match.blobs[i].y,
      setBuild,
      dropLink,
      exportLog,
      setRanked() { o.conn.policy = RANKED; },
    },
    setFaces: k => { for (const i of [0, 1] as const) { session.faces[i].kind = k[i]; session.faces[i].framesLeft = -1; } },
    finishTournament() {
      const big = [1234, 1234] as [number, number];
      while (nextMatch(session.tour)) recordResult(session.tour, { winIdx: 0, score: [25, 23], points: [25, 23], sets: [1, 0], setsMode: 1, stats: { longest: 0, rally: 0, touches: big, smashes: big, faults: big } satisfies MatchStats });
    },
    // A jumped-to score stands for a match that was played: both sides count as having sent input (the 2p idle rule, #1048).
    setScore: s => { session.match.score = [s[0], s[1]]; session.inputSeen = [true, true]; },
    showReason: t => showReason(session.hud, t),
    pinDaytime: d => { session.daytimePin = d; if (d) session.daytime = d; },
    pinSeason,
    spawnGimmick,
    setSkins: r => { for (const i of [0, 1] as const) session.skins[i] = { id: r[i].id, parts: [...r[i].parts] }; },
  };
}

